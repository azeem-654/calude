"""
The worldwide business index: Overture Maps' open Places data, packed so a
Worker can search it with a handful of small reads from R2.

    python build.py --out DIR                          every country
    python build.py --out DIR --countries GB,IE        some
    python build.py --out DIR --fixture fixture.json   made-up rows, for tests
    … --bucket crmpro-staging-places                   and upload as each is done

Run by .github/workflows/places-index.yml. Read by worker/src/lib/placesIndex.ts,
which holds the other half of every format below: change one, change both.

── Why files in R2 and not rows in D1 ──

About 99 million businesses. As D1 rows that is several databases (10 GB each)
and a write charge per row and per index, again at every monthly refresh. As
sorted, compressed files it is a few gigabytes of storage and a few thousand
writes, and a search reads kilobytes.

── The layout, under v/<release>/ ──

  <CC>.d0, .d1 …   the businesses: gzip members of up to CHUNK lines each,
                   sorted by category path, then tier, then position
  <CC>.idx         one 28-byte record per member (ENTRY): its bounding box,
                   where it is, how many lines
  <CC>.json        {"g": [[path, tier, first record, records, lines], …]}
  cats.json        [[path, businesses worldwide], …], the words a trade matches
  gaz.d0 …         places by name: gzip members, one per hash shard
  gaz.idx          SHARDS records of <III: part, offset, length

current.json at the root names the live release and the countries it holds, and
is written after each country's files are up, so a half-finished load only
ever means fewer countries.

Tier 0 has an email address, 1 a website that can be read for one, 2 a phone.
Tier 3 has an email address too, but a doubt with it, in a twelfth column:
`u` Overture is under 40% sure the business still exists; `f2024-03-01` the
address is Foursquare's, last refreshed on that day. A search shows them after
the ones without a doubt, marked, and the daily finders never use them.

── What is left out ──

Permanently closed; confidence under 0.4 (Overture's own estimate that the
place exists) unless there is an email address; no category; nothing to
contact it by; the same name with the same phone. From Foursquare: anything
not refreshed since 2018 (of 600 domains each, 89% still took mail for 2022 on,
85% for 2018-2021 and 72% before; Overture's own are at 90%, doubtful or not),
and an address Overture already has. Links to a social network are not kept as the website: they cannot
be read for an address, and the screen would offer to try.

── Licences ──

Places: CDLA-Permissive-2.0, Apache-2.0 and CC0 by source; commercial use and
storage allowed. Foursquare Open Source Places: Apache-2.0. With HF_TOKEN set
(the owner's Hugging Face account, which has accepted Foursquare's terms) it is
their newest monthly release; without it, the February 2025 one as republished
on Source Cooperative. A token that is refused stops the load: quietly going
back to the old copy would look like a refresh and be a step backwards. Place names and boundaries (divisions): ODbL, from
OpenStreetMap and others, used here only to look a place up; the Worker
returns the credit with every answer.
"""
import argparse, collections, concurrent.futures as cf, glob, gzip, json, math, os, re, struct, sys, time, unicodedata, urllib.parse

import numpy as np

SRC = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
CHUNK = 80                  # lines in one member: one read shows about a page
FORMAT = 2                  # a change to what is kept or how: the same release is then built again beside the old one
FSQ = 'https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/'
FSQ_KEYS = 'fused/fsq-os-places/2025-02-06/places/'
FSQ_HF = 'https://huggingface.co/'
FSQ_REPO = 'datasets/foursquare/fsq-os-places'
FSQ_SINCE = '2018-01-01'
# Reported by people or by Foursquare and not settled yet. `duplicate` is not
# here: copies are matched further down, and the other copy may be flagged too.
FSQ_FLAGS = ['closed', 'delete', 'doesnt_exist', 'privatevenue', 'inappropriate']
PART = 240 * 1024 * 1024    # one file; Cloudflare's upload API takes 300 MB
SHARDS = 16384
ENTRY = struct.Struct('<iiiiIIHH')  # minLat minLon maxLat maxLon (1e-6 deg), offset, length, lines, part
FIRST = ['US', 'GB', 'CA', 'AU', 'IE', 'NZ']
EUROPE = 'DE FR IT ES NL BE PL PT SE NO DK FI CH AT CZ GR RO HU HR SK SI BG RS LT LV EE LU IS MT CY UA'.split()

SOCIAL = r'(facebook\.com|fb\.com|fb\.me|instagram\.com|twitter\.com|//(www\.)?x\.com|linkedin\.com|tiktok\.com|youtube\.com|wa\.me|whatsapp\.com|t\.me)'
EMAIL = r"^[a-z0-9._%+'\-]+@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,}$"


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def norm(s):
    """A place name as it is looked up. The Worker's `placeKey` must agree."""
    s = ''.join(c for c in unicodedata.normalize('NFKD', s.lower()) if unicodedata.category(c)[0] != 'M')
    return ' '.join(''.join(c if unicodedata.category(c)[0] in 'LN' else ' ' for c in s).split())


def fnv(s):
    h = 0x811C9DC5
    for b in s.encode():
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return h


class Parts:
    """Members appended to files of at most PART bytes; none straddles two."""
    def __init__(self, stem):
        self.stem, self.part, self.off, self.files = stem, -1, 0, []
        self._next()

    def _next(self):
        if self.part >= 0:
            self.f.close()
        self.part += 1
        self.off = 0
        self.files.append(f'{self.stem}.d{self.part}')
        self.f = open(self.files[-1], 'wb')

    def add(self, raw):
        # mtime 0: the same rows give the same bytes, so a rebuilt fixture has no diff.
        z = gzip.compress(raw, 6, mtime=0)
        if self.off and self.off + len(z) > PART:
            self._next()
        at = (self.part, self.off, len(z))
        self.f.write(z)
        self.off += len(z)
        return at

    def close(self):
        self.f.close()


# ── Reading Overture ──────────────────────────────────────────────────────

def listing(prefix, src=SRC):
    import requests
    out, token = [], ''
    while True:
        r = requests.get(src, params={'list-type': 2, 'prefix': prefix, **({'continuation-token': token} if token else {})}, timeout=60)
        r.raise_for_status()
        out += re.findall(r'<Key>([^<]*)</Key>', r.text)
        m = re.search(r'<NextContinuationToken>([^<]*)', r.text)
        if not m:
            return out
        token = m.group(1)


def latest_release():
    import requests
    r = requests.get(SRC, params={'list-type': 2, 'prefix': 'release/', 'delimiter': '/'}, timeout=60)
    r.raise_for_status()
    rel = sorted(re.findall(r'<Prefix>release/([0-9][^<]*)/</Prefix>', r.text))
    if not rel:
        sys.exit('Overture lists no release.')
    return rel[-1]


def fetch(key, to, src=SRC, headers=None):
    import requests
    for n in range(5):
        try:
            with requests.get(src + key, stream=True, timeout=60, headers=headers) as r:
                r.raise_for_status()
                want = int(r.headers['Content-Length'])
                with open(to, 'wb') as f:
                    for b in r.iter_content(1 << 20):
                        f.write(b)
            if os.path.getsize(to) == want:
                return to
        except requests.RequestException as e:
            log('retrying', key[-40:], e)
        time.sleep(2 ** n)
    sys.exit(f'Could not download {key}')


def duck(mem='5GB', threads=4, tmp='.'):
    import duckdb
    os.makedirs(f'{tmp}/duck', exist_ok=True)     # it makes its own folder, but not the one above
    d = duckdb.connect()
    d.sql(f"set memory_limit='{mem}'; set threads={threads}; set temp_directory='{tmp}/duck'; set preserve_insertion_order=false; set enable_progress_bar=false")
    return d


def stage_places(release, work, countries):
    """The columns that are kept, a folder per country."""
    keys = listing(f'release/{release}/theme=places/type=place/')
    where = f"and addresses[1].country in ({','.join(repr(c) for c in countries)})" if countries else ''
    # Downloaded three ahead of being read: the network is the slow half.
    ahead = cf.ThreadPoolExecutor(3)
    coming = collections.deque()
    for i, k in enumerate(keys):
        while len(coming) < 3 and i + len(coming) < len(keys):
            j = i + len(coming)
            coming.append(ahead.submit(fetch, keys[j], f'{work}/in{j}.parquet'))
        p = coming.popleft().result()
        d = duck('10GB', tmp=work)
        d.sql(f"""copy (
          select *, case when conf < 0.4 then 'u' else '' end note from (select * exclude (web, em, addresses), addresses[1].country cc,
                 case when regexp_full_match(em, '{EMAIL.strip('^$').replace("'", "''")}') then em else '' end email,
                 coalesce(web, '') website
          from (select replace(id, '-', '') id, names.primary "name", array_to_string(taxonomy.hierarchy, '/') path,
                  coalesce(phones[1], '') phone, addresses[1].freeform street, addresses[1].locality town, addresses[1].postcode postcode,
                  addresses[1].region region, coalesce(confidence, 0) conf, bbox.ymin lat, bbox.xmin lon, addresses,
                  lower(trim(coalesce(emails[1], ''))) em,
                  list_filter(websites, lambda x: not regexp_matches(lower(x), '{SOCIAL}'))[1] web
                from '{p}'
                where operating_status is distinct from 'permanently_closed'
                  and addresses[1].country is not null and len(taxonomy.hierarchy) > 0 and names.primary is not null {where})
          ) where email <> '' or (conf >= 0.4 and (website <> '' or phone <> ''))
        ) to '{work}/places' (format parquet, partition_by (cc), overwrite_or_ignore, filename_pattern 'f{i}_{{i}}')""")
        d.close()
        os.remove(p)
        log(f'staged {i + 1}/{len(keys)}')


def foursquare_release():
    """(day, source, files, headers) of the newest Foursquare release this run may read. The day is '' for the February 2025 copy."""
    import requests
    token = os.environ.get('HF_TOKEN', '').strip()
    if not token:
        return '', FSQ, [k for k in listing(FSQ_KEYS, FSQ) if re.search(r'/\d+\.parquet$', k)], None
    headers = {'Authorization': f'Bearer {token}'}
    # Asked first: the list below answers a wrong token as it would nobody.
    if requests.get(f'{FSQ_HF}api/whoami-v2', headers=headers, timeout=60).status_code == 401:
        sys.exit('Hugging Face does not accept HF_TOKEN: it was mistyped, deleted or has expired.')

    def tree(path):
        r = requests.get(f'{FSQ_HF}api/{FSQ_REPO}/tree/main/{path}', headers=headers, timeout=60)
        r.raise_for_status()
        return [x['path'] for x in r.json()]
    # The newest whole one: a release is listed while it is still being uploaded.
    for rel in sorted((p for p in tree('release') if re.search(r'/dt=\d{4}-\d\d-\d\d$', p)), reverse=True)[:3]:
        files = [p for p in tree(f'{rel}/places/parquet') if p.endswith('.parquet')]
        if len(files) >= 50:
            break
    else:
        sys.exit('Foursquare: none of the last three releases is complete.')
    # The list is public and the files are not, so ask for one now, not after an hour of Overture.
    r = requests.get(f'{FSQ_HF}{FSQ_REPO}/resolve/main/{files[0]}', headers={**headers, 'Range': 'bytes=0-3'}, timeout=60)
    if r.status_code in (401, 403):
        sys.exit("Hugging Face knows HF_TOKEN but will not give it Foursquare's files: accept their terms on "
                 'huggingface.co/datasets/foursquare/fsq-os-places with the same account, or give the token access to public gated repositories.')
    r.raise_for_status()
    return rel[-10:], f'{FSQ_HF}{FSQ_REPO}/resolve/main/', files, headers


def stage_foursquare(work, countries, source):
    """Foursquare's addresses that Overture does not have, with its categories in Overture's words."""
    cats = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'foursquare_categories.json')))
    day, src, keys, headers = source
    if len(keys) < 50:
        raise SystemExit(f'Foursquare: only {len(keys)} files at {src}')
    log('Foursquare release', day or '2025-02-06 (no HF_TOKEN)')
    where = f"and country in ({','.join(repr(c) for c in countries)})" if countries else ''
    os.makedirs(f'{work}/fsq', exist_ok=True)

    def one(i):
        p = f'{work}/fsq-in{i}.parquet'
        fetch(keys[i], p, src, headers)
        d = duck('2GB', 2, f'{work}/fsq{i}')
        # Added in June 2025, so the older copy has no such column.
        flagged = 'unresolved_flags' in d.sql(f"select * from '{p}' limit 0").columns
        sound = f"and not coalesce(list_has_any(unresolved_flags, {FSQ_FLAGS}), false)" if flagged else ''
        d.sql(f"""copy (select fsq_place_id id, name, fsq_category_labels[1] label, coalesce(tel, '') phone, address street, locality town, postcode,
              region, latitude lat, longitude lon, country cc, lower(trim(email)) email,
              case when regexp_matches(lower(coalesce(website, '')), '{SOCIAL}') then '' else coalesce(website, '') end website, left(date_refreshed::varchar, 10) seen
            from '{p}' where date_closed is null and date_refreshed::varchar >= '{FSQ_SINCE}' and email is not null and name is not null
              and country is not null and latitude is not null {sound} {where}) to '{work}/fsq/{i}.parquet' (format parquet)""")
        d.close()
        os.remove(p)
    with cf.ThreadPoolExecutor(4) as ex:
        list(ex.map(one, range(len(keys))))
    d = duck('9GB', tmp=work)
    d.execute('create table cats (label varchar, path varchar)')
    d.executemany('insert into cats values (?, ?)', list(cats.items()))
    rows, known = d.sql(f"select count(*), count(c.path) from '{work}/fsq/*.parquet' f left join cats c using (label)").fetchall()[0]
    log(f'Foursquare: {rows:,} with an address, {known:,} in a category we know')
    d.sql(f"""copy (
        select f.id, f.name, c.path, f.phone, f.street, f.town, f.postcode, case when length(f.region) between 2 and 3 and f.cc in ('US', 'CA', 'AU') then f.cc || '-' || upper(f.region) else '' end region,
          0.3::double conf, f.lat, f.lon, f.cc, f.email, f.website, 'f' || f.seen note
        from '{work}/fsq/*.parquet' f join cats c using (label)
        where regexp_full_match(f.email, '{EMAIL.strip('^$').replace("'", "''")}')
          and f.email not in (select email from read_parquet('{work}/places/*/*.parquet', hive_partitioning=false) where email <> '')
        qualify row_number() over (partition by f.email order by f.seen desc, f.id) = 1
      ) to '{work}/places' (format parquet, partition_by (cc), overwrite_or_ignore, filename_pattern 'fsq_{{i}}')""")
    log(f"Foursquare adds {d.sql(f"select count(*) from read_parquet('{work}/places/*/fsq_*.parquet')").fetchall()[0][0]:,} addresses")
    d.close()


# ── One country ───────────────────────────────────────────────────────────

SORTED = """
with x as (
  select *, lower("name") || chr(9) || case when length(regexp_replace(phone, '[^0-9]', '', 'g')) >= 7
    then right(regexp_replace(phone, '[^0-9]', '', 'g'), 9) else id end k
  from read_parquet('{files}', union_by_name=true)
),
-- One business, one row: the surest record of it, which takes the email address
-- a less sure copy of it has. An address from Foursquare keeps its date.
gave as (select k, arg_max(email, conf) email, arg_max(note, conf) note from x where email <> '' group by k),
one as (
  select x.* replace (case when x.email <> '' then x.email else coalesce(gave.email, '') end as email,
                      case when x.note = '' and x.email = '' and gave.note like 'f%' then gave.note else x.note end as note)
  from x left join gave using (k)
  qualify row_number() over (partition by x.k order by x.note = '' desc, x.email <> '' desc, x.conf desc, x.id) = 1
),
a as (
  select *, case when note <> '' then 3 when email <> '' then 0 when website <> '' then 1 else 2 end tier,
    cast((lat + 90) / 180 * 65535 as ubigint) y0, cast((lon + 180) / 360 * 65535 as ubigint) x0
  from one
  where note = '' or email not in (select email from one where note = '' and email <> '')
  qualify note = '' or row_number() over (partition by note <> '', email order by conf desc, id) = 1
)
select path, tier, lat, lon,
  concat_ws(chr(9), id, {clean}, printf('%.5f', lat), printf('%.5f', lon)) || case when note <> '' then chr(9) || note else '' end line
from a order by path, tier, spread(y0) * 2 + spread(x0), id
"""
COLS = [('"name"', 160), ('email', 160), ('phone', 40), ('website', 300), ('street', 160), ('town', 80), ('postcode', 16), ('region', 10)]
CLEAN = ', '.join(f"left(regexp_replace(coalesce({c}, ''), '\\s+', ' ', 'g'), {n})" for c, n in COLS)

def spread_sql():
    # The usual bit-interleave, unrolled: DuckDB macros cannot name a step.
    a = '((v | (v << 8)) & 16711935)'
    b = f'(({a} | ({a} << 4)) & 252645135)'
    c = f'(({b} | ({b} << 2)) & 858993459)'
    return f'create macro spread(v) as (({c} | ({c} << 1)) & 1431655765)'


def pack_country(args):
    cc, files, out, work, mem = args
    d = duck(mem, 2, f'{work}/{cc}')
    d.sql(spread_sql())
    reader = d.sql(SORTED.format(files=files, clean=CLEAN)).to_arrow_reader(50_000)
    parts, idx, groups = Parts(f'{out}/{cc}'), bytearray(), []
    key, lines, lat, lon = None, [], [], []
    total = [0, 0, 0, 0]
    n = 0

    def flush():
        nonlocal n
        if not lines:
            return
        start = n
        la, lo = np.round(np.array(lat) * 1e6).astype(int), np.round(np.array(lon) * 1e6).astype(int)
        for i in range(0, len(lines), CHUNK):
            j = i + CHUNK
            part, off, ln = parts.add('\n'.join(lines[i:j]).encode())
            idx.extend(ENTRY.pack(la[i:j].min(), lo[i:j].min(), la[i:j].max(), lo[i:j].max(), off, ln, len(lines[i:j]), part))
            n += 1
        groups.append([key[0], key[1], start, n - start, len(lines)])
        total[key[1]] += len(lines)

    for b in reader:
        path, tier = b.column(0).to_pylist(), b.column(1).to_pylist()
        la, lo, li = b.column(2).to_pylist(), b.column(3).to_pylist(), b.column(4).to_pylist()
        i = 0
        while i < len(path):
            k = (path[i], tier[i])
            j = i + 1
            while j < len(path) and path[j] == k[0] and tier[j] == k[1]:
                j += 1
            if k != key:
                flush()
                key, lines, lat, lon = k, [], [], []
            lines += li[i:j]; lat += la[i:j]; lon += lo[i:j]
            i = j
    flush()
    parts.close()
    open(f'{out}/{cc}.idx', 'wb').write(idx)
    json.dump({'g': groups}, open(f'{out}/{cc}.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    return cc, total, [*parts.files, f'{out}/{cc}.idx', f'{out}/{cc}.json']


# ── Places by name ────────────────────────────────────────────────────────

def rings(geom):
    """A boundary small enough to send: its largest pieces, simplified to its own scale."""
    import shapely
    if geom is None or geom.is_empty:
        return None
    polys = sorted(shapely.get_parts(geom), key=lambda g: -g.area)
    polys = [g for g in polys[:12] if g.geom_type == 'Polygon' and g.area >= polys[0].area * 0.004]
    if not polys:
        return None
    tol = math.sqrt(sum(g.area for g in polys)) / 70
    out = []
    for g in polys:
        xy = np.round(shapely.get_coordinates(shapely.simplify(g.exterior, tol)) * 1e4).astype(int)
        if len(xy) < 4:
            continue
        out.append(np.vstack([xy[:1], np.diff(xy, axis=0)[:-1]]).reshape(-1).tolist())  # [lon, lat, dlon, dlat, …]; the closing point is implied
    return out or None


def area_file(a):
    import pyarrow.parquet as pq, pyarrow.compute as pc, shapely
    path, keep = a
    f, out = pq.ParquetFile(path), {}
    keep = np.load(keep, allow_pickle=True)['ids']
    keep = set(keep.tolist())
    for b in f.iter_batches(500, columns=['division_id', 'class', 'geometry']):
        b = b.filter(pc.equal(b.column('class'), 'land'))
        ids = b.column('division_id').to_pylist()
        pick = [i for i, x in enumerate(ids) if x in keep]
        if not pick:
            continue
        geo = b.column('geometry')
        for i in pick:
            g = shapely.from_wkb(geo[i].as_py())
            r = rings(g)
            if r:
                out[ids[i]] = r
    return out


def gazetteer(release, out, work):
    keys = listing(f'release/{release}/theme=divisions/')
    div = fetch(next(k for k in keys if '/type=division/' in k), f'{work}/div.parquet')
    d = duck('10GB', tmp=work)
    rows = d.sql(f"""
      select id, subtype, class, country, region, population, names, hierarchies[1] h, bbox.xmin lon, bbox.ymin lat
      from '{div}' where country is not null and names.primary is not null and (
        subtype in ('country', 'dependency', 'region', 'county', 'localadmin', 'borough')
        or (subtype = 'locality' and (class is distinct from 'hamlet' or population is not null or wikidata is not null))
        or (subtype in ('macrohood', 'neighborhood') and (population is not null or wikidata is not null)))""").to_arrow_table()
    d.close()
    ids, sub = rows['id'].to_pylist(), rows['subtype'].to_pylist()
    # A country is searched whole, so its outline is never needed.
    np.savez(f'{work}/keep.npz', ids=np.array([i for i, s in zip(ids, sub) if s not in ('country', 'dependency')], dtype=object))
    log(f'{len(ids)} places to look up')
    shape = {}
    areas = [k for k in keys if '/type=division_area/' in k]
    files = list(cf.ThreadPoolExecutor(4).map(lambda k: fetch(k[1], f'{work}/area{k[0]}.parquet'), enumerate(areas)))
    with cf.ProcessPoolExecutor(4) as ex:
        for r in ex.map(area_file, [(f, f'{work}/keep.npz') for f in files]):
            shape.update(r)
    for f in files:
        os.remove(f)
    log(f'{len(shape)} boundaries')
    write_gazetteer((r for b in rows.to_batches(20_000) for r in b.to_pylist()), shape, out)


def write_gazetteer(divs, shape, out):
    shards = collections.defaultdict(list)
    n = 0
    for r in divs:
        up = {x['subtype']: x['name'] for x in (r['h'] or [])}
        nm = r['names']
        big = r['subtype'] in ('country', 'dependency', 'region') or (r['population'] or 0) >= 50_000
        common = nm.get('common') or []
        common = dict(common.items() if isinstance(common, dict) else common)
        other = list(common.values()) if big else [common.get('en')]
        other += [x['value'] for x in (nm.get('rules') or []) if x.get('variant') in ('common', 'official', 'alternate', 'short')]
        main = {norm(nm['primary']), norm(common.get('en') or '')} - {''}
        keys = main | {norm(x) for x in other if x}
        if r['subtype'] == 'region' and r['region'] and re.fullmatch(r'(US|CA|AU)-[A-Z]{2,3}', r['region']):
            keys.add(r['region'][3:].lower())   # "TX"
        rec = [common.get('en') or nm['primary'], r['subtype'], r['class'] or '', r['country'], r['region'] or '', up.get('region') or '', up.get('county') or '',
               r['population'] or 0, round(r['lat'], 4), round(r['lon'], 4), shape.get(r['id'])]
        for k in keys - {''}:
            shards[fnv(k) % SHARDS].append(json.dumps([k, 1 if k in main else 0, *rec], separators=(',', ':'), ensure_ascii=False))
            n += 1
    parts, idx = Parts(f'{out}/gaz'), bytearray()
    for s in range(SHARDS):
        idx += struct.pack('<III', *(parts.add(('[' + ','.join(sorted(shards[s])) + ']').encode()) if s in shards else (0, 0, 0)))
    parts.close()
    open(f'{out}/gaz.idx', 'wb').write(idx)
    log(f'gazetteer: {n} names')


# ── Cloudflare ────────────────────────────────────────────────────────────

class Bucket:
    def __init__(self, name):
        import requests
        self.s = requests.Session()
        self.s.headers['Authorization'] = 'Bearer ' + os.environ['CLOUDFLARE_API_TOKEN']
        self.url = f"https://api.cloudflare.com/client/v4/accounts/{os.environ['CLOUDFLARE_ACCOUNT_ID']}/r2/buckets/{name}"

    def _do(self, method, path, **kw):
        import requests
        for n in range(6):
            try:
                if kw.get('file'):
                    with open(kw['file'], 'rb') as f:
                        r = self.s.request(method, self.url + path, data=f, timeout=900)
                else:
                    r = self.s.request(method, self.url + path, data=kw.get('data'), params=kw.get('params'), timeout=120)
                if r.status_code < 500 and r.status_code != 429:
                    return r
                why = r.status_code
            except requests.RequestException as e:
                why = type(e).__name__
            log(f'{method} {path[:80]}: {why}, trying again')
            time.sleep(5 * 2 ** n)
        sys.exit(f'Cloudflare would not take {method} {path}')

    def put(self, key, file=None, data=None):
        r = self._do('PUT', '/objects/' + urllib.parse.quote(key), file=file, data=data)
        if not r.ok:
            sys.exit(f'Uploading {key} was refused: {r.status_code} {r.text[:300]}')

    def get_json(self, key):
        r = self._do('GET', '/objects/' + key)
        return r.json() if r.ok else None

    def keys(self, prefix=''):
        out, cur = [], None
        while True:
            r = self._do('GET', '/objects', params={'prefix': prefix, 'per_page': 1000, **({'cursor': cur} if cur else {})})
            r.raise_for_status()
            j = r.json()
            out += [o['key'] for o in j['result']]
            cur = (j.get('result_info') or {}).get('cursor')
            if not cur or not j['result']:
                return out

    def delete(self, key):
        self._do('DELETE', '/objects/' + urllib.parse.quote(key))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--work', default='')
    ap.add_argument('--countries', default='')
    ap.add_argument('--release', default='')
    ap.add_argument('--fixture', default='')
    ap.add_argument('--bucket', default='')
    ap.add_argument('--no-gazetteer', action='store_true')
    ap.add_argument('--if-newer', action='store_true', help='stop when the bucket already holds this release, or was never loaded')
    a = ap.parse_args()
    work = a.work or a.out + '-work'
    os.makedirs(work, exist_ok=True)
    fx = json.load(open(a.fixture)) if a.fixture else None
    release = fx['release'] if fx else a.release or latest_release()
    # Foursquare's day is part of the name: a newer one is then a new index beside
    # the live one, not files changed under a search that is reading them.
    fsq = None if fx else foursquare_release()
    prefix = f"v/{release}-{FORMAT}{'-f' + fsq[0] if fsq and fsq[0] else ''}/"
    out = f'{a.out}/{prefix}'.rstrip('/')
    os.makedirs(out, exist_ok=True)
    bucket = Bucket(a.bucket) if a.bucket else None
    now = bucket.get_json('current.json') if bucket else None
    if a.if_newer and (not now or now['release'] > release or now['prefix'] == prefix):
        return log(f"nothing to do: the bucket holds {now['release'] if now else 'nothing yet (load it by hand first)'}, Overture has {release}")
    log('release', release)
    want = [c.strip().upper() for c in a.countries.split(',') if c.strip()]

    if fx:
        import duckdb
        d = duckdb.connect()
        os.makedirs(f'{work}/places', exist_ok=True)
        cols = ['id', 'name', 'path', 'cc', 'phone', 'street', 'town', 'postcode', 'region', 'conf', 'lat', 'lon', 'email', 'website', 'note']
        for cc in sorted({r['cc'] for r in fx['places']}):
            os.makedirs(f'{work}/places/cc={cc}', exist_ok=True)
            json.dump([{c: r.get(c, '') for c in cols if c != 'cc'} for r in fx['places'] if r['cc'] == cc], open(f'{work}/{cc}.json', 'w'))
            d.sql(f"copy (select * from read_json('{work}/{cc}.json')) to '{work}/places/cc={cc}/f.parquet'")
    elif not glob.glob(f'{work}/places/*'):
        stage_places(release, work, want)
        stage_foursquare(work, want, fsq)

    d = duck('8GB', tmp=work)
    cats = d.sql(f"select path, count(*) n from read_parquet('{work}/places/*/*.parquet') group by 1 order by 1").fetchall()
    d.close()
    json.dump(cats, open(f'{out}/cats.json', 'w'), separators=(',', ':'))
    if fx:
        write_gazetteer(fx['divisions'], {r['id']: r['rings'] for r in fx['divisions'] if r.get('rings')}, out)
    elif not a.no_gazetteer:
        gazetteer(release, out, work)

    current = {'release': release, 'prefix': prefix, 'built': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'countries': {}}
    if fx:
        current['built'] = release[:10] + 'T00:00:00Z'
    if now and now['prefix'] == prefix:
        current['countries'] = now['countries']
    if bucket:
        for f in [f'{out}/cats.json', *glob.glob(f'{out}/gaz.*')]:
            bucket.put(prefix + os.path.basename(f), file=f)
        log('uploaded the names and categories')

    size = lambda c: sum(os.path.getsize(f) for f in glob.glob(f'{work}/places/cc={c}/*'))
    have = sorted((os.path.basename(p)[3:] for p in glob.glob(f'{work}/places/cc=*')), key=lambda c: -size(c))
    stage = lambda c: (0, FIRST.index(c)) if c in FIRST else (1, 0) if c in EUROPE else (2, 0)
    have.sort(key=stage)

    def finish(r):
        cc, total, files = r
        current['countries'][cc] = {'rows': sum(total), 'emails': total[0] + total[3], 'websites': total[1], 'unsure': total[3]}
        if bucket:
            for f in files:
                bucket.put(prefix + os.path.basename(f), file=f)
                os.remove(f)
            # A newer release replaces the old one only once every country is
            # in, so customers never lose a country mid-refresh. A first load
            # (or more of the same release) goes live country by country.
            if not now or now['prefix'] == prefix:
                bucket.put('current.json', data=json.dumps(current))
        log(cc, f'{sum(total):,} businesses, {total[0] + total[3]:,} with an email, {total[3]:,} of them less sure')

    if have and size(have[0]) > 300e6:   # one very large country has the machine to itself
        finish(pack_country((have[0], f'{work}/places/cc={have[0]}/*.parquet', out, work, '9GB')))
        have = have[1:]
    with cf.ProcessPoolExecutor(1 if fx else 3) as ex:
        for r in ex.map(pack_country, [(c, f'{work}/places/cc={c}/*.parquet', out, work, '3GB') for c in have]):
            finish(r)
    json.dump(current, open(f'{a.out}/current.json', 'w'), indent=1)
    if bucket:
        bucket.put('current.json', data=json.dumps(current))
        for k in bucket.keys('v/'):       # only what this script writes, and only older releases
            if not k.startswith(prefix):
                bucket.delete(k)
    t = current['countries'].values()
    log(f"done: {len(t)} countries, {sum(x['rows'] for x in t):,} businesses, {sum(x['emails'] for x in t):,} with an email")


if __name__ == '__main__':
    main()

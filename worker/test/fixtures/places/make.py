"""The test index's rows, all invented (example.com addresses, reserved phone
numbers), packed by the real builder so the test reads the real format.

    python worker/test/fixtures/places/make.py
    python scripts/places/build.py --fixture worker/test/fixtures/places/rows.json --out worker/test/fixtures/places/index --work /tmp/places-fixture
"""
import json, os
S = 'services_and_business/home_service/'
ROOF, PLUMB = S + 'ceiling_and_roofing_repair_and_service/roofing', S + 'plumbing'
DENT, ORTHO = 'health_care/outpatient_care_facility/dental_clinic', 'health_care/outpatient_care_facility/dental_clinic/orthodontics'
rows, n = [], 0


def add(cc, region, town, lat, lon, path, name, count, email=False, web=False, spread=0.02):
    global n
    for i in range(count):
        n += 1
        d = f'{name}{i + 1}'.lower().replace(' ', '').replace("'", '')
        rows.append(dict(cc=cc, region=region, town=town, id=f'{n:032x}', path=path, name=f'{name} {i + 1}', conf=0.9, postcode='',
                         street=f'{i + 1} Example Street', phone=f'+1555{n:07d}', email=f'hello@{d}.example.com' if email else '',
                         website=f'https://{d}.example.com' if web or email else '',
                         lat=lat + spread * ((i * 7) % 11 - 5) / 5, lon=lon + spread * ((i * 3) % 11 - 5) / 5))


add('GB', 'GB-ENG', 'Leeds', 53.80, -1.55, DENT, 'Leeds Dental', 150, email=True)
add('GB', 'GB-ENG', 'Leeds', 53.80, -1.55, DENT, 'Leeds Smiles', 40, web=True)
add('GB', '', 'Leeds', 53.80, -1.55, ORTHO, 'Leeds Braces', 5)
add('GB', 'GB-ENG', 'Bradford', 53.795, -1.76, DENT, 'Bradford Dental', 30, email=True)
add('US', 'US-TX', 'Austin', 30.27, -97.74, ROOF, 'Austin Roofing', 20, email=True)
add('US', 'US-TX', 'Dallas', 32.78, -96.80, ROOF, 'Dallas Roofing', 90, web=True)
add('US', 'US-TX', 'Austin', 30.27, -97.74, PLUMB, 'Austin Plumbing', 3)
add('US', 'US-LA', 'Shreveport', 32.52, -93.75, ROOF, 'Shreveport Roofing', 10, email=True)
add('US', 'US-VA', 'Richmond', 37.54, -77.44, ROOF, 'Richmond Roofing', 7, email=True)

# Three with a doubt, one Leeds Dental 1 already has the address of, and a second record of Leeds Braces 1 that brings its email.
add('GB', 'GB-ENG', 'Leeds', 53.80, -1.55, DENT, 'Maybe Dental', 4, email=True)
for r, note in zip(rows[-4:], ['u', 'u', 'f2024-03-01', 'u']):
    r.update(note=note, conf=0.3)
rows[-2]['id'] = rows[-2]['id'][8:]
rows[-1]['email'] = 'hello@leedsdental1.example.com'
add('GB', 'GB-ENG', 'Leeds', 53.80, -1.55, ORTHO, 'Leeds Braces', 1, email=True)
rows[-1].update(note='u', conf=0.2, phone=next(r['phone'] for r in rows if r['name'] == 'Leeds Braces 1'))
add('GB', 'GB-ENG', 'Leeds', 53.80, -1.55, PLUMB, 'Old Pipes', 2, email=True)   # nobody but these, for the screen
rows[-2].update(note='u', conf=0.3)
rows[-1].update(note='f2024-03-01', conf=0.3)


def box(a, b, c, d):   # south west north east, as build.py writes a ring: 1e-4 degrees, longitude first, deltas
    p = [(b, a), (d, a), (d, c), (b, c)]
    q = [(round(x * 1e4), round(y * 1e4)) for x, y in p]
    return [[*q[0], *[v for i in range(1, 4) for v in (q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])]]]


def div(id, name, subtype, country, lat, lon, region='', cls='', pop=None, up=(), ring=None, en=None, alt=()):
    h = [dict(subtype=s, name=v) for s, v in up]
    return dict(id=id, subtype=subtype, **{'class': cls or None}, country=country, region=region or None, population=pop, lat=lat, lon=lon, h=h, rings=ring,
                names=dict(primary=name, common={'en': en} if en else {}, rules=[dict(variant='alternate', value=a) for a in alt]))


UK, ENG = ('country', 'United Kingdom'), ('region', 'England')
US = ('country', 'United States')
divs = [
    div('uk', 'United Kingdom', 'country', 'GB', 54, -2, pop=67_000_000),
    div('us', 'United States', 'country', 'US', 39, -98, pop=331_000_000),
    div('de', 'Deutschland', 'country', 'DE', 51, 10, pop=83_000_000, en='Germany'),
    div('eng', 'England', 'region', 'GB', 52.5, -1.5, 'GB-ENG', pop=56_000_000, ring=box(49.9, -6, 55.8, 1.8)),
    div('leeds', 'Leeds', 'locality', 'GB', 53.8, -1.55, 'GB-ENG', 'city', 766_399, [UK, ENG, ('county', 'Leeds')], box(53.70, -1.70, 53.95, -1.30)),
    div('leedsal', 'Leeds', 'locality', 'US', 33.55, -86.54, 'US-AL', 'town', 12_000, [US, ('region', 'Alabama')]),
    div('bradford', 'Bradford', 'locality', 'GB', 53.795, -1.76, 'GB-ENG', 'city', 349_000, [UK, ENG]),
    div('bradfordc', 'Bradford', 'county', 'GB', 53.8, -1.85, 'GB-ENG', up=[UK, ENG], ring=box(53.72, -2.05, 53.96, -1.70)),
    div('tx', 'Texas', 'region', 'US', 31, -99, 'US-TX', pop=29_145_505, up=[US], ring=box(25.8, -106.7, 36.5, -93.5)),
    div('va', 'Virginia', 'region', 'US', 37.5, -78.5, 'US-VA', pop=8_631_393, up=[US], ring=box(36.5, -83.7, 39.5, -75.2)),
    div('austin', 'Austin', 'locality', 'US', 30.27, -97.74, 'US-TX', 'city', 961_855, [US, ('region', 'Texas')], box(30.1, -97.95, 30.52, -97.56)),
    div('rva', 'Richmond', 'locality', 'US', 37.54, -77.44, 'US-VA', 'city', 226_610, [US, ('region', 'Virginia')]),
    div('rlon', 'Richmond', 'locality', 'GB', 51.46, -0.30, 'GB-ENG', 'town', 21_469, [UK, ENG]),
    div('ny', 'New York', 'region', 'US', 43, -75, 'US-NY', pop=20_201_249, up=[US], ring=box(40.5, -79.8, 45, -71.8)),
    div('nyc', 'New York', 'locality', 'US', 40.71, -74.0, 'US-NY', 'city', 8_467_513, [US, ('region', 'New York')], alt=['New York City']),
    div('muc', 'München', 'locality', 'DE', 48.14, 11.58, 'DE-BY', 'city', 1_488_202, [('country', 'Germany'), ('region', 'Bayern')], en='Munich'),
]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rows.json')
json.dump(dict(release='2026-01-01.0', places=rows, divisions=divs), open(out, 'w'), indent=None, ensure_ascii=False)

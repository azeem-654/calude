package com.protectedcentral.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/* Hand-written: `npx cap add android` replaces this file with the bare
   template, which would bring back Capacitor's "No connection" on every
   failed load. See ShellWebViewClient. */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        /* The bridge exists once super.onCreate has run; the first load has
           started, and its callbacks arrive after this, on the new client. */
        if (bridge != null) bridge.setWebViewClient(new ShellWebViewClient(bridge));
    }
}

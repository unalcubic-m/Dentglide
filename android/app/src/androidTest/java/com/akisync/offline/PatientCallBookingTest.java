package com.akisync.offline;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.content.Context;
import android.content.res.AssetManager;
import android.database.sqlite.SQLiteDatabase;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PatientCallBookingTest {
    // This WebView reads the installed APK's frontend. Its origin, database and calendar
    // are isolated so running this test on a clinician's phone cannot change their records.
    public static final class Trial {
        final File database;
        final CountDownLatch done = new CountDownLatch(1);
        volatile String result = "";

        Trial(File database) { this.database = database; }

        @JavascriptInterface public synchronized String read() throws IOException, JSONException {
            if (database.length() == 0) return "null";
            FolderDatabase.Snapshot row = FolderDatabase.readSnapshot(database);
            return new JSONObject().put("revision", row.revision()).put("records", row.records()).toString();
        }

        @JavascriptInterface public synchronized void write(int revision, String records) throws IOException {
            int current = database.length() == 0 ? 0 : FolderDatabase.readSnapshot(database).revision();
            if (current != revision) throw new IllegalStateException("Test snapshot has changed");
            File staged = File.createTempFile("call-write-", ".sqlite", database.getParentFile());
            try {
                FolderDatabase.writeSnapshot(staged, new FolderDatabase.Snapshot(current + 1, records));
                if (!staged.renameTo(database)) throw new IOException("Cannot replace test snapshot");
            } finally {
                if (staged.exists()) SQLiteDatabase.deleteDatabase(staged);
            }
        }

        @JavascriptInterface public void finish(String message) {
            result = message;
            done.countDown();
        }
    }

    @Test public void availabilityAndBookingSurviveReloadOnTheDevice() throws Exception {
        JSONObject saved = runTrial("/#/planning");
        assertEquals(1, saved.getJSONArray("patientDeclines").length());
        assertEquals(1, saved.getJSONArray("appointments").length());
    }

    @Test public void assignedOfferNeedsAHoldBeforeSavingAndCanBeUndone() throws Exception {
        JSONObject saved = runTrial("/?assigned#/today");
        assertEquals(0, saved.getJSONArray("appointments").length());
        assertEquals("Assigned", saved.getJSONArray("patients").getJSONObject(2).getString("status"));
    }

    @Test public void holdingCalendarTimeOpensThePatientCallQueue() throws Exception {
        JSONObject saved = runTrial("/?calendar#/today");
        assertEquals(0, saved.getJSONArray("appointments").length());
    }

    private JSONObject runTrial(String route) throws Exception {
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        Context target = instrumentation.getTargetContext();
        File file = File.createTempFile("call-trial-", ".sqlite", target.getCacheDir());
        Trial trial = new Trial(file);
        AtomicReference<WebView> view = new AtomicReference<>();
        // A unique test origin also isolates DOM storage from other instrumentation runs.
        String host = "call-" + System.nanoTime() + ".invalid";
        try {
            instrumentation.runOnMainSync(() -> {
                WebView web = new WebView(target);
                view.set(web);
                float density = target.getResources().getDisplayMetrics().density;
                int width = Math.round(384 * density), height = Math.round(832 * density);
                web.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
                web.layout(0, 0, width, height);
                web.getSettings().setJavaScriptEnabled(true);
                web.getSettings().setDomStorageEnabled(true);
                web.getSettings().setAllowFileAccess(false);
                web.getSettings().setAllowContentAccess(false);
                web.addJavascriptInterface(trial, "callTest");
                web.setWebViewClient(new WebViewClient() {
                    @Override public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest request) {
                        String path = request.getUrl().getPath();
                        try {
                            if (!host.equals(request.getUrl().getHost()) || path == null || path.contains(".."))
                                throw new IOException("Unrecognized test URL");
                            AssetManager assets = target.getAssets();
                            if (path.equals("/call-test.js")) return new WebResourceResponse("application/javascript", "UTF-8",
                                instrumentation.getContext().getAssets().open("call-test.js"));
                            if (path.equals("/")) {
                                try (InputStream input = assets.open("public/index.html")) {
                                    String html = new java.util.Scanner(input, "UTF-8").useDelimiter("\\A").next();
                                    html = html.replace("<head>", "<head><script src=\"/call-test.js\"></script>");
                                    return new WebResourceResponse("text/html", "UTF-8", new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
                                }
                            }
                            String type = path.endsWith(".js") ? "application/javascript" : path.endsWith(".css") ? "text/css" : "image/svg+xml";
                            return new WebResourceResponse(type, "UTF-8", assets.open("public" + path));
                        } catch (IOException error) {
                            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", null, null);
                        }
                    }
                });
                web.loadUrl("https://" + host + route);
            });
            assertTrue("The installed scheduling UI did not finish its trial", trial.done.await(90, TimeUnit.SECONDS));
            assertEquals("ok", trial.result);
            return new JSONObject(FolderDatabase.readSnapshot(file).records());
        } finally {
            instrumentation.runOnMainSync(() -> {
                if (view.get() != null) view.get().destroy();
                android.webkit.WebStorage.getInstance().deleteOrigin("https://" + host);
            });
            SQLiteDatabase.deleteDatabase(file);
        }
    }
}

package com.bizmunity.app;

import android.os.Bundle;
import android.text.TextUtils;
import android.util.Log;
import com.getcapacitor.BridgeActivity;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        ensureFirebaseInitialized();
        super.onCreate(savedInstanceState);
    }

    /**
     * With android/app/google-services.json present, Firebase initialises itself and this does nothing.
     * Without it (before the Android app is registered in the Firebase Console), the native auth plugin
     * would crash on start, so Firebase is initialised from the same web config the app already uses.
     */
    private void ensureFirebaseInitialized() {
        try {
            if (!FirebaseApp.getApps(this).isEmpty()) {
                return;
            }
            int apiKeyId = getResources().getIdentifier("bz_fallback_api_key", "string", getPackageName());
            if (apiKeyId == 0) {
                return;
            }
            String apiKey = getString(apiKeyId);
            String appId = getStringRes("bz_fallback_app_id");
            String projectId = getStringRes("bz_fallback_project_id");
            if (TextUtils.isEmpty(apiKey) || TextUtils.isEmpty(appId) || TextUtils.isEmpty(projectId)) {
                return;
            }
            FirebaseOptions options = new FirebaseOptions.Builder()
                .setApiKey(apiKey)
                .setApplicationId(appId)
                .setProjectId(projectId)
                .setGcmSenderId(getStringRes("bz_fallback_sender_id"))
                .setStorageBucket(getStringRes("bz_fallback_storage_bucket"))
                .build();
            FirebaseApp.initializeApp(this, options);
            Log.w("Bizmunity", "google-services.json missing: Firebase initialised from the web config");
        } catch (Exception e) {
            Log.e("Bizmunity", "Firebase fallback init failed", e);
        }
    }

    private String getStringRes(String name) {
        int id = getResources().getIdentifier(name, "string", getPackageName());
        return id == 0 ? null : getString(id);
    }
}

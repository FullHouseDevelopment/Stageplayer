package com.stageplay.app;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Looper;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.activity.ComponentActivity;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;

final class ShowMode {
    private static final String PREFS = "showmode";
    private static final String KEY_SAVED_FILTER = "saved_dnd_filter";
    private static final String KEY_POLICY_CATS = "saved_policy_cats";
    private static final String KEY_POLICY_CALLS = "saved_policy_calls";
    private static final String KEY_POLICY_MSGS = "saved_policy_msgs";
    private static final String KEY_POLICY_FX = "saved_policy_fx";
    private static final String KEY_HAS_POLICY = "saved_has_policy";
    private static final String KEY_MEDIA_VOL = "saved_media_vol";
    private static final int SAMPLE_RATE = 44100;
    private static final double TONE_HZ = 19.0;
    private static final double TONE_AMP = 0.01;

    private final ComponentActivity activity;
    private final NotificationManager notifications;
    private final AudioManager audio;
    private final SharedPreferences prefs;

    private boolean enabled;
    private boolean dndHeld;
    private AudioTrack tone;
    private Thread toneThread;
    private volatile boolean toneRunning;

    ShowMode(ComponentActivity activity) {
        this.activity = activity;
        this.notifications = (NotificationManager) activity.getSystemService(Context.NOTIFICATION_SERVICE);
        this.audio = (AudioManager) activity.getSystemService(Context.AUDIO_SERVICE);
        this.prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        restoreDndIfStale();
    }

    String setEnabledFromJs(boolean on) {
        if (Looper.myLooper() == Looper.getMainLooper()) return apply(on);
        CountDownLatch latch = new CountDownLatch(1);
        String[] result = new String[1];
        activity.runOnUiThread(() -> {
            result[0] = apply(on);
            latch.countDown();
        });
        try {
            latch.await(3, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return result[0] != null ? result[0] : statusJson();
    }

    void onResume() {
        if (enabled) applyDnd(true);
    }

    void shutdown() {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            apply(false);
            return;
        }
        CountDownLatch latch = new CountDownLatch(1);
        activity.runOnUiThread(() -> {
            apply(false);
            latch.countDown();
        });
        try {
            latch.await(2, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private String apply(boolean on) {
        if (on) {
            enabled = true;
            activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            startTone();
            if (!hasDndAccess()) {
                activity.startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));
            } else {
                applyDnd(true);
            }
        } else {
            enabled = false;
            activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            stopTone();
            applyDnd(false);
        }
        return statusJson();
    }

    private boolean hasDndAccess() {
        return notifications != null && notifications.isNotificationPolicyAccessGranted();
    }

    private void applyDnd(boolean hold) {
        if (notifications == null || !hasDndAccess()) {
            if (!hold) restoreDndIfStale();
            return;
        }
        if (hold) {
            if (!dndHeld) {
                saveCurrentDnd();
                dndHeld = true;
            }
            applyShowPolicy();
            keepMediaAudible();
            return;
        }
        restoreDndIfStale();
        dndHeld = false;
    }

    private void saveCurrentDnd() {
        SharedPreferences.Editor edit = prefs.edit();
        edit.putInt(KEY_SAVED_FILTER, notifications.getCurrentInterruptionFilter());
        NotificationManager.Policy policy = notifications.getNotificationPolicy();
        if (policy != null) {
            edit.putBoolean(KEY_HAS_POLICY, true);
            edit.putInt(KEY_POLICY_CATS, policy.priorityCategories);
            edit.putInt(KEY_POLICY_CALLS, policy.priorityCallSenders);
            edit.putInt(KEY_POLICY_MSGS, policy.priorityMessageSenders);
            edit.putInt(KEY_POLICY_FX, policy.suppressedVisualEffects);
        }
        if (audio != null) {
            edit.putInt(KEY_MEDIA_VOL, audio.getStreamVolume(AudioManager.STREAM_MUSIC));
        }
        edit.apply();
    }

    private void applyShowPolicy() {
        int categories = 0;
        if (Build.VERSION.SDK_INT >= 28) {
            categories = NotificationManager.Policy.PRIORITY_CATEGORY_MEDIA
                    | NotificationManager.Policy.PRIORITY_CATEGORY_ALARMS
                    | NotificationManager.Policy.PRIORITY_CATEGORY_SYSTEM;
        }
        notifications.setNotificationPolicy(new NotificationManager.Policy(
                categories,
                0,
                0,
                suppressedVisuals()));
        notifications.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
    }

    private int suppressedVisuals() {
        int fx = NotificationManager.Policy.SUPPRESSED_EFFECT_SCREEN_OFF
                | NotificationManager.Policy.SUPPRESSED_EFFECT_SCREEN_ON;
        if (Build.VERSION.SDK_INT >= 28) {
            fx |= NotificationManager.Policy.SUPPRESSED_EFFECT_FULL_SCREEN_INTENT
                    | NotificationManager.Policy.SUPPRESSED_EFFECT_LIGHTS
                    | NotificationManager.Policy.SUPPRESSED_EFFECT_PEEK
                    | NotificationManager.Policy.SUPPRESSED_EFFECT_STATUS_BAR
                    | NotificationManager.Policy.SUPPRESSED_EFFECT_BADGE
                    | NotificationManager.Policy.SUPPRESSED_EFFECT_AMBIENT
                    | NotificationManager.Policy.SUPPRESSED_EFFECT_NOTIFICATION_LIST;
        }
        return fx;
    }

    private void keepMediaAudible() {
        if (audio == null) return;
        audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0);
        int saved = prefs.getInt(KEY_MEDIA_VOL, -1);
        int current = audio.getStreamVolume(AudioManager.STREAM_MUSIC);
        if (current <= 0 && saved > 0) {
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, saved, 0);
        }
    }

    private void restoreDndIfStale() {
        if (!prefs.contains(KEY_SAVED_FILTER) && !prefs.contains(KEY_HAS_POLICY)) return;
        if (notifications != null && notifications.isNotificationPolicyAccessGranted()) {
            if (prefs.getBoolean(KEY_HAS_POLICY, false)) {
                notifications.setNotificationPolicy(new NotificationManager.Policy(
                        prefs.getInt(KEY_POLICY_CATS, 0),
                        prefs.getInt(KEY_POLICY_CALLS, 0),
                        prefs.getInt(KEY_POLICY_MSGS, 0),
                        prefs.getInt(KEY_POLICY_FX, 0)));
            }
            if (prefs.contains(KEY_SAVED_FILTER)) {
                notifications.setInterruptionFilter(
                        prefs.getInt(KEY_SAVED_FILTER, NotificationManager.INTERRUPTION_FILTER_ALL));
            }
        }
        if (audio != null && prefs.contains(KEY_MEDIA_VOL)) {
            int saved = prefs.getInt(KEY_MEDIA_VOL, -1);
            if (saved >= 0) audio.setStreamVolume(AudioManager.STREAM_MUSIC, saved, 0);
        }
        prefs.edit()
                .remove(KEY_SAVED_FILTER)
                .remove(KEY_HAS_POLICY)
                .remove(KEY_POLICY_CATS)
                .remove(KEY_POLICY_CALLS)
                .remove(KEY_POLICY_MSGS)
                .remove(KEY_POLICY_FX)
                .remove(KEY_MEDIA_VOL)
                .apply();
        dndHeld = false;
    }

    private void startTone() {
        if (toneRunning) return;
        int min = AudioTrack.getMinBufferSize(
                SAMPLE_RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
        int bufferSize = Math.max(min, SAMPLE_RATE);
        tone = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build())
                .setAudioFormat(new AudioFormat.Builder()
                        .setSampleRate(SAMPLE_RATE)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build())
                .setBufferSizeInBytes(bufferSize)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build();
        toneRunning = true;
        tone.play();
        toneThread = new Thread(this::writeTone, "show-tone");
        toneThread.start();
    }

    private void writeTone() {
        short[] chunk = new short[2048];
        double phase = 0;
        double step = 2 * Math.PI * TONE_HZ / SAMPLE_RATE;
        while (toneRunning) {
            for (int i = 0; i < chunk.length; i++) {
                chunk[i] = (short) (Math.sin(phase) * TONE_AMP * Short.MAX_VALUE);
                phase += step;
                if (phase > Math.PI * 2) phase -= Math.PI * 2;
            }
            AudioTrack track = tone;
            if (track == null || !toneRunning) break;
            if (track.write(chunk, 0, chunk.length) < 0) break;
        }
    }

    private void stopTone() {
        toneRunning = false;
        Thread thread = toneThread;
        AudioTrack track = tone;
        toneThread = null;
        tone = null;
        if (thread != null) {
            try {
                thread.join(400);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        if (track != null) {
            try {
                track.pause();
                track.flush();
                track.release();
            } catch (RuntimeException ignored) {
            }
        }
    }

    String statusJson() {
        JSONObject json = new JSONObject();
        try {
            json.put("enabled", enabled);
            json.put("screen", enabled);
            json.put("tone", enabled && toneRunning);
            json.put("dnd", dndHeld);
            json.put("needDndAccess", enabled && !hasDndAccess());
        } catch (JSONException ignored) {
        }
        return json.toString();
    }
}

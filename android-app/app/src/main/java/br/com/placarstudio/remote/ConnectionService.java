package br.com.placarstudio.remote;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class ConnectionService extends Service {
    private static final String CHANNEL_ID = "placar_studio_connection";
    private static final int NOTIFICATION_ID = 4567;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private PowerManager.WakeLock wakeLock;
    private boolean running;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        PowerManager powerManager = (PowerManager) getSystemService(POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PlacarStudio:RemoteFeed");
            wakeLock.acquire(6 * 60 * 60 * 1000L);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForeground(NOTIFICATION_ID, notification("Mantendo a conexão ativa"));
        if (!running) {
            running = true;
            handler.post(this::heartbeat);
        }
        return START_STICKY;
    }

    private void heartbeat() {
        if (!running) return;
        if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire(6 * 60 * 60 * 1000L);
        executor.execute(() -> {
            SharedPreferences prefs = getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE);
            String server = prefs.getString("server_url", "");
            String token = prefs.getString("token", "");
            String gameId = prefs.getString("target_game_id", "game_1");
            String message = "Conexão interrompida · tentando novamente";
            if (!server.isEmpty() && !token.isEmpty()) {
                try {
                    JSONObject result = MainActivity.HttpJson.post(server, "/api/remote/heartbeat", new JSONObject().put("targetGameId", gameId), token);
                    JSONObject assignment = result.optJSONObject("assignment");
                    if (assignment != null) {
                        prefs.edit()
                                .putString("target_game_id", assignment.optString("gameId", gameId))
                                .putString("match_url", assignment.optString("url", ""))
                                .putLong("match_url_revision", assignment.optLong("urlRevision", 0))
                                .apply();
                        message = assignment.optBoolean("active", false)
                                ? "Alimentando · " + assignment.optString("name", "Jogo")
                                : "Em espera · " + assignment.optString("name", "Jogo");
                    } else {
                        message = "Conectado · sincronizando jogos";
                    }
                } catch (Exception ignored) {}
            }
            String finalMessage = message;
            handler.post(() -> {
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager != null) manager.notify(NOTIFICATION_ID, notification(finalMessage));
                handler.postDelayed(this::heartbeat, 10000);
            });
        });
    }

    private Notification notification(String text) {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pending = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle("Placar Studio Remote")
                .setContentText(text)
                .setContentIntent(pending)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Conexão do placar", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Mantém o alimentador do Flashscore conectado ao placar.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

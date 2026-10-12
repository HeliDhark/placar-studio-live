package br.com.placarstudio.remote;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    public static final String PREFS = "placar_studio_remote";
    private static final int DISCOVERY_PORT = 4568;
    private static final String DISCOVERY_MESSAGE = "PLACAR_STUDIO_DISCOVER_V1";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private EditText serverUrl;
    private EditText deviceName;
    private EditText matchUrl;
    private Spinner gameSlot;
    private TextView connectionTitle;
    private TextView connectionDetail;
    private TextView feedStatus;
    private WebView webView;
    private ArrayAdapter<String> gameAdapter;
    private final List<String> gameIds = new ArrayList<>();
    private final List<String> gameNames = new ArrayList<>();
    private String readerScript = "";
    private boolean pairingPollRunning = false;
    private boolean assignmentPollRunning = false;
    private boolean updatingGames = false;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);

        serverUrl = findViewById(R.id.serverUrl);
        deviceName = findViewById(R.id.deviceName);
        matchUrl = findViewById(R.id.matchUrl);
        gameSlot = findViewById(R.id.gameSlot);
        connectionTitle = findViewById(R.id.connectionTitle);
        connectionDetail = findViewById(R.id.connectionDetail);
        feedStatus = findViewById(R.id.feedStatus);
        webView = findViewById(R.id.flashscoreWebView);

        String savedGameId = prefs.getString("target_game_id", "game_1");
        gameIds.add(savedGameId);
        gameNames.add("Jogo selecionado");
        gameAdapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, gameNames);
        gameAdapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        gameSlot.setAdapter(gameAdapter);
        gameSlot.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (updatingGames || position < 0 || position >= gameIds.size()) return;
                prefs.edit().putString("target_game_id", gameIds.get(position)).apply();
                if (!prefs.getString("token", "").isEmpty()) pollAssignmentOnce();
            }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });

        serverUrl.setText(prefs.getString("server_url", ""));
        deviceName.setText(prefs.getString("device_name", Build.MODEL));
        matchUrl.setText(prefs.getString("match_url", ""));

        readerScript = readAsset("flashscore-reader.js");
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setOffscreenPreRaster(true);
        webView.setBackgroundColor(Color.WHITE);
        webView.addJavascriptInterface(new FeedBridge(), "PlacarStudioAndroid");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String host = request.getUrl().getHost();
                return host == null || !(host.equals("flashscore.com.br") || host.endsWith(".flashscore.com.br"));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && url.contains("flashscore.com.br/jogo/")) {
                    view.evaluateJavascript(readerScript, null);
                    setFeedStatus("Página aberta. Aguardando a primeira leitura…", false);
                }
            }
        });

        Button discoverButton = findViewById(R.id.discoverButton);
        Button connectButton = findViewById(R.id.connectButton);
        Button openMatchButton = findViewById(R.id.openMatchButton);
        discoverButton.setOnClickListener(view -> discoverServer());
        connectButton.setOnClickListener(view -> connect());
        openMatchButton.setOnClickListener(view -> openMatch());

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 101);
        }

        String savedMatch = prefs.getString("match_url", "");
        if (!savedMatch.isEmpty()) webView.loadUrl(savedMatch);
        restoreConnectionStatus();
    }

    private void restoreConnectionStatus() {
        if (!prefs.getString("token", "").isEmpty()) {
            setConnectionStatus("Autorizado", "A chave segura está salva neste aparelho.", true);
            startConnectionService();
            startAssignmentPoll();
        } else if (!prefs.getString("pairing_id", "").isEmpty()) {
            setConnectionStatus("Aguardando autorização", "Confirme o pedido no computador principal.", false);
            startPairingPoll();
        } else {
            setConnectionStatus("Não conectado", "Descubra o computador ou informe o endereço manualmente.", false);
        }
    }

    private void saveSettings() throws Exception {
        String normalized = HttpJson.normalizeBase(serverUrl.getText().toString());
        String previous = prefs.getString("server_url", "");
        SharedPreferences.Editor editor = prefs.edit()
                .putString("server_url", normalized)
                .putString("device_name", clean(deviceName.getText().toString(), Build.MODEL))
                .putString("target_game_id", targetGameId());
        if (!previous.isEmpty() && !previous.equals(normalized)) editor.remove("token").remove("pairing_id");
        editor.apply();
        serverUrl.setText(normalized);
    }

    private String targetGameId() {
        int position = gameSlot.getSelectedItemPosition();
        if (position >= 0 && position < gameIds.size()) return gameIds.get(position);
        return prefs.getString("target_game_id", "game_1");
    }

    private void connect() {
        try {
            saveSettings();
        } catch (Exception error) {
            setConnectionStatus("Endereço inválido", error.getMessage(), false);
            return;
        }
        setConnectionStatus("Conectando…", "Verificando o computador principal.", false);
        executor.execute(() -> {
            try {
                String base = prefs.getString("server_url", "");
                String token = prefs.getString("token", "");
                if (!token.isEmpty()) {
                    JSONObject heartbeat = new JSONObject().put("targetGameId", prefs.getString("target_game_id", "game_1"));
                    JSONObject result = HttpJson.post(base, "/api/remote/heartbeat", heartbeat, token);
                    runOnUiThread(() -> {
                        applyHeartbeat(result);
                        setConnectionStatus("Conectado", "Este aparelho já está autorizado.", true);
                        startConnectionService();
                        startAssignmentPoll();
                    });
                    return;
                }
                String deviceId = prefs.getString("device_id", "");
                if (deviceId.isEmpty()) {
                    deviceId = UUID.randomUUID().toString();
                    prefs.edit().putString("device_id", deviceId).apply();
                }
                JSONObject body = new JSONObject()
                        .put("deviceId", deviceId)
                        .put("name", prefs.getString("device_name", Build.MODEL))
                        .put("platform", "Android " + Build.VERSION.RELEASE);
                JSONObject result = HttpJson.post(base, "/api/remote/request", body, "");
                prefs.edit().putString("pairing_id", result.getString("pairingId")).apply();
                runOnUiThread(() -> {
                    setConnectionStatus("Pedido enviado", "Clique em Autorizar na guia Remoto do computador principal.", false);
                    startPairingPoll();
                });
            } catch (Exception error) {
                runOnUiThread(() -> setConnectionStatus("Falha na conexão", error.getMessage(), false));
            }
        });
    }

    private void startPairingPoll() {
        if (pairingPollRunning) return;
        pairingPollRunning = true;
        handler.post(this::pollPairing);
    }

    private void pollPairing() {
        if (!pairingPollRunning) return;
        executor.execute(() -> {
            try {
                String pairingId = prefs.getString("pairing_id", "");
                if (pairingId.isEmpty()) throw new Exception("O pedido de autorização não está mais disponível.");
                JSONObject result = HttpJson.post(
                        prefs.getString("server_url", ""),
                        "/api/remote/status",
                        new JSONObject().put("pairingId", pairingId),
                        ""
                );
                String status = result.optString("status");
                if ("approved".equals(status)) {
                    prefs.edit().putString("token", result.getString("token")).remove("pairing_id").apply();
                    pairingPollRunning = false;
                    runOnUiThread(() -> {
                        setConnectionStatus("Aparelho autorizado", "A conexão segura foi salva automaticamente.", true);
                        startConnectionService();
                        startAssignmentPoll();
                    });
                    return;
                }
                if ("rejected".equals(status)) {
                    prefs.edit().remove("pairing_id").apply();
                    pairingPollRunning = false;
                    runOnUiThread(() -> setConnectionStatus("Pedido recusado", result.optString("message", "Solicite novamente."), false));
                    return;
                }
                runOnUiThread(() -> setConnectionStatus("Aguardando autorização", "Confirme o pedido no computador principal.", false));
                handler.postDelayed(this::pollPairing, 1300);
            } catch (Exception error) {
                pairingPollRunning = false;
                runOnUiThread(() -> setConnectionStatus("Autorização interrompida", error.getMessage(), false));
            }
        });
    }

    private void startAssignmentPoll() {
        if (assignmentPollRunning) return;
        assignmentPollRunning = true;
        handler.post(this::pollAssignment);
    }

    private void pollAssignment() {
        if (!assignmentPollRunning) return;
        pollAssignmentOnce();
        handler.postDelayed(this::pollAssignment, 3000);
    }

    private void pollAssignmentOnce() {
        String token = prefs.getString("token", "");
        String base = prefs.getString("server_url", "");
        if (token.isEmpty() || base.isEmpty()) return;
        String gameId = targetGameId();
        prefs.edit().putString("target_game_id", gameId).apply();
        executor.execute(() -> {
            try {
                JSONObject result = HttpJson.post(base, "/api/remote/heartbeat", new JSONObject().put("targetGameId", gameId), token);
                runOnUiThread(() -> applyHeartbeat(result));
            } catch (Exception error) {
                runOnUiThread(() -> setConnectionStatus("Reconectando…", error.getMessage(), false));
            }
        });
    }

    private void applyHeartbeat(JSONObject result) {
        JSONArray games = result.optJSONArray("games");
        String selectedId = prefs.getString("target_game_id", "game_1");
        if (games != null && games.length() > 0) {
            updatingGames = true;
            gameIds.clear();
            gameNames.clear();
            for (int index = 0; index < games.length(); index++) {
                JSONObject game = games.optJSONObject(index);
                if (game == null || game.optString("id").isEmpty()) continue;
                gameIds.add(game.optString("id"));
                gameNames.add(game.optString("name", "Jogo " + (index + 1)));
            }
            gameAdapter.notifyDataSetChanged();
            int selection = Math.max(0, gameIds.indexOf(selectedId));
            gameSlot.setSelection(selection, false);
            if (!gameIds.isEmpty()) prefs.edit().putString("target_game_id", gameIds.get(selection)).apply();
            updatingGames = false;
        }

        JSONObject assignment = result.optJSONObject("assignment");
        if (assignment == null) return;
        String assignmentGameId = assignment.optString("gameId", selectedId);
        int assignmentPosition = gameIds.indexOf(assignmentGameId);
        if (assignmentPosition >= 0 && assignmentPosition != gameSlot.getSelectedItemPosition()) {
            updatingGames = true;
            gameSlot.setSelection(assignmentPosition, false);
            prefs.edit().putString("target_game_id", assignmentGameId).apply();
            updatingGames = false;
        }
        long revision = assignment.optLong("urlRevision", 0);
        long savedRevision = prefs.getLong("match_url_revision", -1);
        String assignedUrl = assignment.optString("url", "");
        if (revision != savedRevision || !assignedUrl.equals(matchUrl.getText().toString().trim())) {
            prefs.edit().putLong("match_url_revision", revision).putString("match_url", assignedUrl).apply();
            matchUrl.setText(assignedUrl);
            if (assignedUrl.isEmpty()) {
                webView.loadUrl("about:blank");
                setFeedStatus("O link desta partida foi removido no painel.", false);
            } else {
                webView.loadUrl(assignedUrl);
                setFeedStatus("Link recebido do painel · abrindo a partida…", false);
            }
        } else if (!assignment.optBoolean("active", false)) {
            setFeedStatus("Em espera · outro alimentador está cuidando deste jogo.", false);
        }
        setConnectionStatus("Conectado", result.optString("serverName", "Placar Studio Live") + " · links sincronizados", true);
    }

    private void discoverServer() {
        setConnectionStatus("Procurando…", "Buscando o Placar Studio nesta rede.", false);
        executor.execute(() -> {
            WifiManager.MulticastLock lock = null;
            try {
                WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wifi != null) {
                    lock = wifi.createMulticastLock("placar-studio-discovery");
                    lock.setReferenceCounted(false);
                    lock.acquire();
                }
                String found = discoverAddress();
                runOnUiThread(() -> {
                    serverUrl.setText(found);
                    setConnectionStatus("Computador encontrado", found, true);
                });
            } catch (Exception error) {
                runOnUiThread(() -> setConnectionStatus("Não foi encontrado", "Confirme a mesma rede e o Firewall do Windows. Você também pode digitar o endereço.", false));
            } finally {
                if (lock != null && lock.isHeld()) lock.release();
            }
        });
    }

    private String discoverAddress() throws Exception {
        byte[] request = DISCOVERY_MESSAGE.getBytes(StandardCharsets.UTF_8);
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.setBroadcast(true);
            socket.setSoTimeout(650);
            List<InetAddress> broadcasts = new ArrayList<>();
            broadcasts.add(InetAddress.getByName("255.255.255.255"));
            for (NetworkInterface network : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!network.isUp() || network.isLoopback()) continue;
                for (InterfaceAddress address : network.getInterfaceAddresses()) {
                    if (address.getBroadcast() != null) broadcasts.add(address.getBroadcast());
                }
            }
            for (InetAddress broadcast : broadcasts) {
                try { socket.send(new DatagramPacket(request, request.length, broadcast, DISCOVERY_PORT)); } catch (Exception ignored) {}
            }
            long deadline = System.currentTimeMillis() + 2600;
            while (System.currentTimeMillis() < deadline) {
                try {
                    byte[] buffer = new byte[2048];
                    DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                    socket.receive(packet);
                    JSONObject result = new JSONObject(new String(packet.getData(), 0, packet.getLength(), StandardCharsets.UTF_8));
                    if ("placar-studio-live".equals(result.optString("service"))) {
                        return "http://" + packet.getAddress().getHostAddress() + ":" + result.optInt("port", 4567);
                    }
                } catch (java.net.SocketTimeoutException ignored) {}
            }
        }
        throw new Exception("Servidor não encontrado.");
    }

    private void openMatch() {
        try {
            String value = matchUrl.getText().toString().trim();
            URL parsed = new URL(value);
            if (!(parsed.getHost().equals("flashscore.com.br") || parsed.getHost().endsWith(".flashscore.com.br")) || !parsed.getPath().startsWith("/jogo/")) {
                throw new Exception("Use o link exato de uma partida do Flashscore.");
            }
            saveSettings();
            String token = prefs.getString("token", "");
            if (token.isEmpty()) throw new Exception("Autorize este aparelho antes de sincronizar o link.");
            String gameId = targetGameId();
            setFeedStatus("Enviando o link para o painel…", false);
            executor.execute(() -> {
                try {
                    JSONObject body = new JSONObject().put("targetGameId", gameId).put("url", value);
                    JSONObject result = HttpJson.post(prefs.getString("server_url", ""), "/api/remote/link", body, token);
                    runOnUiThread(() -> {
                        applyHeartbeat(result);
                        prefs.edit().putString("match_url", value).apply();
                        if (!value.equals(webView.getUrl())) webView.loadUrl(value);
                        setFeedStatus("Link sincronizado com o painel · abrindo a partida…", false);
                    });
                } catch (Exception error) {
                    runOnUiThread(() -> setFeedStatus("Não foi possível sincronizar: " + error.getMessage(), true));
                }
            });
        } catch (Exception error) {
            setFeedStatus(error.getMessage(), true);
        }
    }

    private void startConnectionService() {
        try {
            saveSettings();
            Intent intent = new Intent(this, ConnectionService.class);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent); else startService(intent);
        } catch (Exception error) {
            setConnectionStatus("Autorizado", "Não foi possível ativar o modo contínuo: " + error.getMessage(), true);
        }
    }

    private void setConnectionStatus(String title, String detail, boolean good) {
        connectionTitle.setText(title);
        connectionTitle.setTextColor(getColor(good ? R.color.success : R.color.text));
        connectionDetail.setText(detail == null ? "" : detail);
    }

    private void setFeedStatus(String text, boolean error) {
        feedStatus.setText(text == null ? "" : text);
        feedStatus.setTextColor(getColor(error ? R.color.accent : R.color.muted));
    }

    private String readAsset(String name) {
        try (InputStream input = getAssets().open(name); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) >= 0) output.write(buffer, 0, count);
            return output.toString(StandardCharsets.UTF_8.name());
        } catch (Exception error) {
            return "";
        }
    }

    private String clean(String value, String fallback) {
        String result = value == null ? "" : value.trim();
        return result.isEmpty() ? fallback : result;
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack(); else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        pairingPollRunning = false;
        assignmentPollRunning = false;
        handler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        super.onDestroy();
    }

    public final class FeedBridge {
        @JavascriptInterface
        public void send(String json) {
            String token = prefs.getString("token", "");
            if (token.isEmpty()) {
                runOnUiThread(() -> setFeedStatus("Autorize este aparelho antes de alimentar o placar.", true));
                return;
            }
            executor.execute(() -> {
                try {
                    JSONObject payload = new JSONObject(json);
                    payload.put("targetGameId", prefs.getString("target_game_id", "game_1"));
                    JSONObject result = HttpJson.post(prefs.getString("server_url", ""), "/api/remote/flashscore", payload, token);
                    if (result.optBoolean("accepted")) {
                        runOnUiThread(() -> setFeedStatus("Flashscore conectado · enviando para " + gameSlot.getSelectedItem(), false));
                    } else {
                        String reason = result.optString("reason");
                        runOnUiThread(() -> setFeedStatus(humanReason(reason), true));
                    }
                } catch (Exception error) {
                    runOnUiThread(() -> setFeedStatus("Falha ao enviar: " + error.getMessage(), true));
                }
            });
        }
    }

    private String humanReason(String reason) {
        if ("different_match".equals(reason)) return "Esta página não corresponde ao link configurado no jogo escolhido.";
        if ("missing_selected_match".equals(reason)) return "Configure o link do Flashscore neste Jogo no painel principal.";
        if ("invalid_game_slot".equals(reason)) return "O jogo escolhido não existe mais. Atualize a lista.";
        if ("standby_feeder".equals(reason)) return "Em espera: outro alimentador está cuidando deste jogo.";
        return "O painel recusou esta leitura do Flashscore.";
    }

    public static final class HttpJson {
        private HttpJson() {}

        public static String normalizeBase(String value) throws Exception {
            URL url = new URL(value == null ? "" : value.trim());
            if (!("http".equals(url.getProtocol()) || "https".equals(url.getProtocol())) || url.getHost().isEmpty()) {
                throw new Exception("Use um endereço iniciado por http:// ou https://.");
            }
            int port = url.getPort();
            return url.getProtocol() + "://" + url.getHost() + (port > 0 ? ":" + port : "");
        }

        public static JSONObject post(String base, String path, JSONObject body, String token) throws Exception {
            HttpURLConnection connection = (HttpURLConnection) new URL(normalizeBase(base) + path).openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(6000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            if (token != null && !token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
            byte[] bytes = (body == null ? "{}" : body.toString()).getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(bytes);
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            StringBuilder text = new StringBuilder();
            if (stream != null) {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) text.append(line);
                }
            }
            JSONObject result = text.length() > 0 ? new JSONObject(text.toString()) : new JSONObject();
            connection.disconnect();
            if (status < 200 || status >= 300) throw new Exception(result.optString("message", "HTTP " + status));
            return result;
        }
    }
}

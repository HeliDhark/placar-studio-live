// Remover placar — efeito para o plugin "Shader Filter" (obs-shaderfilter) do OBS.
// Apaga um recorte retangular da imagem (o placar da emissora) e preenche com a imagem em volta dele.
// O Placar Studio Live configura os números deste filtro sozinho (página "Remover placar" do painel, pelo WebSocket do OBS); dá também para ajustar à mão.
// Modo 0 = copiar de ao lado (cobre o recorte com outro pedaço da própria imagem, deslocado por DeslocX/DeslocY;
//          em cima de torcida fica quase invisível e continua se mexendo, porque é o vídeo ao vivo).
// Modo 1 = preencher com a imagem em volta (puxa as cores das quatro bordas para dentro, pesando pela distância).
// Modo 2 = desfoque (mistura a borda inteira do recorte).
// Modo 3 = mostrar o recorte (vermelho translúcido) para conferir se ele cobre o placar.

uniform float Esquerda<string label = "Esquerda (px)"; string widget_type = "slider"; float minimum = 0; float maximum = 3840; float step = 1;> = 40;
uniform float Topo<string label = "Topo (px)"; string widget_type = "slider"; float minimum = 0; float maximum = 2160; float step = 1;> = 30;
uniform float Largura<string label = "Largura (px)"; string widget_type = "slider"; float minimum = 1; float maximum = 3840; float step = 1;> = 360;
uniform float Altura<string label = "Altura (px)"; string widget_type = "slider"; float minimum = 1; float maximum = 2160; float step = 1;> = 90;
uniform float Arredondado<string label = "Cantos arredondados (px)"; string widget_type = "slider"; float minimum = 0; float maximum = 80; float step = 1;> = 6;
uniform float Suave<string label = "Borda suave (px)"; string widget_type = "slider"; float minimum = 0; float maximum = 40; float step = 1;> = 6;
uniform float DeslocX<string label = "Copiar de: deslocamento X (px)"; string widget_type = "slider"; float minimum = -3840; float maximum = 3840; float step = 1;> = 0;
uniform float DeslocY<string label = "Copiar de: deslocamento Y (px)"; string widget_type = "slider"; float minimum = -2160; float maximum = 2160; float step = 1;> = 96;
uniform int Modo<string label = "Modo"; string widget_type = "select"; int option_0_value = 0; string option_0_label = "Copiar de ao lado"; int option_1_value = 1; string option_1_label = "Preencher com a imagem em volta"; int option_2_value = 2; string option_2_label = "Desfoque"; int option_3_value = 3; string option_3_label = "Mostrar o recorte";> = 0;

float4 pick(float2 px)
{
    return image.Sample(textureSampler, clamp(px * uv_pixel_interval, float2(0.0, 0.0), float2(1.0, 1.0)));
}

// Distância (px, negativa dentro) até a borda de um retângulo de cantos arredondados.
float roundedDistance(float2 p, float2 center, float2 half_size, float radius)
{
    float2 q = abs(p - center) - half_size + radius;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float4 mainImage(VertData v_in) : TARGET
{
    float2 px = v_in.uv / uv_pixel_interval;
    float4 original = image.Sample(textureSampler, v_in.uv);
    float2 lo = float2(Esquerda, Topo);
    float2 hi = float2(Esquerda + Largura, Topo + Altura);
    float2 center = (lo + hi) * 0.5;
    float2 half_size = (hi - lo) * 0.5;
    float radius = min(Arredondado, min(half_size.x, half_size.y));
    float d = roundedDistance(px, center, half_size, radius);
    // Fora do recorte (com a borda suave): a imagem como está.
    if (d > 0.0)
        return original;
    float inside = Suave > 0.0 ? smoothstep(0.0, Suave, -d) : 1.0;
    if (Modo == 3)
        return lerp(original, float4(1.0, 0.0, 0.0, 1.0), 0.45 * inside + 0.1);
    float4 fill = float4(0.0, 0.0, 0.0, 0.0);
    float total = 0.0;
    if (Modo == 0) {
        fill = pick(px + float2(DeslocX, DeslocY));
        fill.a = original.a;
        return lerp(original, fill, inside);
    }
    if (Modo == 2) {
        // Desfoque: média de pontos ao redor da borda de fora do recorte.
        for (int i = 0; i < 24; i++) {
            float t = (float(i) + 0.5) / 24.0;
            float4 a = pick(float2(lerp(lo.x, hi.x, t), lo.y - 3.0));
            float4 b = pick(float2(lerp(lo.x, hi.x, t), hi.y + 3.0));
            float4 c = pick(float2(lo.x - 3.0, lerp(lo.y, hi.y, t)));
            float4 e = pick(float2(hi.x + 3.0, lerp(lo.y, hi.y, t)));
            fill += a + b + c + e;
            total += 4.0;
        }
        fill /= total;
    } else {
        // Preencher: as quatro bordas puxadas para dentro, pesadas pela distância (perto da borda vale mais),
        // com algumas amostras vizinhas para não virar listras.
        float dl = px.x - lo.x + 1.0;
        float dr = hi.x - px.x + 1.0;
        float dt = px.y - lo.y + 1.0;
        float db = hi.y - px.y + 1.0;
        for (int k = -2; k <= 2; k++) {
            float o = float(k) * 3.0;
            float wl = 1.0 / (dl * dl);
            float wr = 1.0 / (dr * dr);
            float wt = 1.0 / (dt * dt);
            float wb = 1.0 / (db * db);
            fill += pick(float2(lo.x - 3.0, px.y + o)) * wl + pick(float2(hi.x + 3.0, px.y + o)) * wr
                  + pick(float2(px.x + o, lo.y - 3.0)) * wt + pick(float2(px.x + o, hi.y + 3.0)) * wb;
            total += wl + wr + wt + wb;
        }
        fill /= total;
    }
    fill.a = original.a;
    return lerp(original, fill, inside);
}

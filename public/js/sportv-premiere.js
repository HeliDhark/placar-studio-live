(function () {
  'use strict';

  // Vinheta Institucional Premiere 2026 (D:\2026-12-01 23-12-17.mp4, 27:33 — 1654,87 a 1658,62), recriada quadro a
  // quadro em 1920×1080: selo PREMIERE no retângulo azul; "futebol" vazado letra a letra e cheio; o azul toma a tela com
  // o selo em cima e o trem de quadrados (ciano, azul-marinho, roxo) embaixo; faixa inclinada ciano; "Brasileirão"
  // gigante passando; cartão ciano "Brasileirão 2026" que encolhe dentro da moldura azul.

  // ---- Regras puras (testadas) ----
  const TOTAL_MS = 3750;
  const C = { navy: '#090538', blue: '#1a0af0', cyan: '#14e3ee', violet: '#6a0af0', white: '#ffffff' };
  const clean = (value, max) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
  function premiereView(request, year) {
    const title = clean(request && request.text, 40) || `Brasileirão ${year}`;
    // A palavra que passa gigante é a primeira do título ("Brasileirão").
    return { premiere: true, title, giant: title.split(' ')[0], word: 'futebol', total: TOTAL_MS };
  }
  function track(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      if (t <= points[i][0]) { const [a, va] = points[i - 1]; const [b, vb] = points[i]; return va + ((vb - va) * (t - a)) / (b - a); }
    }
    return points[points.length - 1][1];
  }
  // Letras do "futebol" vazado (quantas aparecem) e o retângulo azul crescendo até a tela (ms).
  const M = {
    letters: [[200, 1], [330, 3], [460, 5], [600, 6], [700, 7]],
    rectL: [[790, 450], [880, 417], [930, 160], [960, 0]],
    rectR: [[790, 1470], [880, 1503], [930, 1760], [960, 1920]],
    rectT: [[790, 336], [880, 321], [930, 120], [960, 0]],
    rectB: [[790, 783], [880, 801], [930, 960], [960, 1080]],
    slant: [[1760, 1250], [2000, 1680]],
    giantX: [[2000, -1700], [2200, -2900]],
    card: [[2200, 1.38], [2260, 1.12], [2350, 1.03], [2600, 1]],
    frame: [[2200, 0], [2260, 22], [2350, 44], [2600, 54]]
  };
  // Trem dos quadrados embaixo: [ciano, azul-marinho, roxo] anda uma coluna a cada passo (medido: 960, 1130, 1300, 1460, 1630).
  function trainAt(t) {
    const steps = [960, 1130, 1300, 1460, 1630];
    const step = steps.filter(at => t >= at).length - 1;
    const colors = [C.blue, C.blue, C.blue];
    [C.cyan, C.navy, C.violet].forEach((color, i) => { const col = step - i; if (col >= 0 && col < 3) colors[col] = color; });
    return colors;
  }

  window.PlacarPremiereVinhetaRules = { premiereView, trainAt, track, M, TOTAL_MS, C };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); if (className) node.className = className; parent.appendChild(node); return node; };
  const place = (node, x, y, w, h) => Object.assign(node.style, { position: 'absolute', left: `${x}px`, top: `${y}px`, width: `${Math.max(0, w)}px`, height: `${Math.max(0, h)}px` });
  function badge(parent, x, y, w, h) {
    const node = make('sptv-pm-badge', parent);
    place(node, x, y, w, h);
    node.style.fontSize = `${Math.round(h * 0.62)}px`;
    node.textContent = 'PREMIERE';
    return node;
  }
  function build(root, view) {
    const node = make('sptv-pm', root);
    place(node, 0, 0, 1920, 1080);
    const el = { node };
    // Cena A: selo no retângulo e "futebol".
    el.a = make('sptv-pm-scene', node);
    el.a.style.background = C.navy;
    el.rect = make('', el.a);
    el.rect.style.background = C.blue;
    el.rect.style.position = 'absolute';
    el.badgeA = badge(el.a, 678, 516, 564, 90);
    el.outline = make('sptv-pm-word is-outline', el.a);
    el.filled = make('sptv-pm-word', el.a);
    [el.outline, el.filled].forEach(word => place(word, 291, 150, 1420, 760));
    el.letters = [...view.word].map(letter => { const span = make('', el.outline, 'span'); span.textContent = letter; return span; });
    el.filled.textContent = view.word;
    // Cena C: tela azul, selo em cima, trem de quadrados.
    el.c = make('sptv-pm-scene', node);
    el.c.style.background = C.blue;
    badge(el.c, 537, 231, 825, 132);
    el.cols = [0, 1, 2].map(i => { const col = make('', el.c); place(col, i * 640, 540, 640, 540); return col; });
    // Cena D: faixa inclinada.
    el.d = make('sptv-pm-scene', node);
    el.d.style.background = C.navy;
    el.slash = make('', el.d);
    place(el.slash, 0, 0, 1920, 1080);
    el.slash.style.background = C.cyan;
    // Cena E: a palavra gigante passando.
    el.e = make('sptv-pm-scene', node);
    el.e.style.background = C.cyan;
    el.giant = make('sptv-pm-giant', el.e);
    el.giant.textContent = view.giant;
    // Cena F: o cartão.
    el.f = make('sptv-pm-scene', node);
    el.f.style.background = C.blue;
    el.card = make('sptv-pm-card', el.f);
    el.title = make('sptv-pm-title', el.card);
    el.title.textContent = view.title;
    // Título comprido: aperta na largura (no ar, 1386 px de texto).
    el.sq = 1;
    const squeeze = () => {
      el.sq = Math.min(1, 1400 / Math.max(1, el.title.scrollWidth));
      // "futebol" condensado como no ar: cabe entre x 291 e 1711.
      [el.outline, el.filled].forEach(word => { word.style.transform = ''; const k = 1420 / Math.max(1, word.scrollWidth); word.style.transformOrigin = '0 0'; word.style.transform = `scaleX(${k.toFixed(3)})`; });
    };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    return {
      node,
      paint(t) {
        const show = (scene, from, to) => { scene.style.display = t >= from && t < to ? '' : 'none'; };
        show(el.a, 0, 960);
        show(el.c, 960, 1760);
        show(el.d, 1760, 2000);
        show(el.e, 2000, 2200);
        show(el.f, 2200, Infinity);
        if (t < 960) {
          if (t < 790) place(el.rect, 480, 348, 960, 423);
          else place(el.rect, track(M.rectL, t), track(M.rectT, t), track(M.rectR, t) - track(M.rectL, t), track(M.rectB, t) - track(M.rectT, t));
          el.badgeA.style.display = t < 200 ? '' : 'none';
          const count = t < 200 ? 0 : Math.round(track(M.letters, t));
          el.letters.forEach((span, i) => { span.style.visibility = i < count ? '' : 'hidden'; });
          // "futebol" vazado até 760 ms; cheio por um instante; some quando o azul cresce.
          el.outline.style.display = t >= 200 && t < 760 ? '' : 'none';
          el.filled.style.display = t >= 760 && t < 790 ? '' : 'none';
          el.rect.style.display = t >= 760 && t < 790 ? 'none' : '';
        } else if (t < 1760) {
          trainAt(t).forEach((color, i) => { el.cols[i].style.background = color; });
        } else if (t < 2000) {
          // Paralelogramo ciano: borda direita inclinada (em cima mais à direita) que anda para a direita.
          const top = track(M.slant, t);
          el.slash.style.clipPath = `polygon(180px 0, ${top}px 0, ${top - 165}px 1080px, 0 1080px)`;
        } else if (t < 2200) {
          // O fim da palavra ("…eirão") passa pela tela da direita para a esquerda.
          const tail = el.giant.scrollWidth - 1920;
          const k = Math.max(0, Math.min(1, (t - 2000) / 200));
          el.giant.style.transform = `translateX(${(-tail + 1000 - 700 * k).toFixed(0)}px)`;
        } else {
          const k = track(M.card, t);
          const frame = track(M.frame, t);
          place(el.card, frame, frame, 1920 - 2 * frame, 1080 - 2 * frame);
          el.title.style.transform = `scale(${(k * el.sq).toFixed(4)}, ${k.toFixed(4)})`;
        }
      }
    };
  }

  window.PlacarPremiereVinheta = { build };
})();

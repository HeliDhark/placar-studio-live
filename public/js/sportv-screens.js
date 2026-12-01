(function () {
  'use strict';

  // Telas cheias do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-novos-4-estatisticas.png):
  // estatísticas do jogo, ranking de uma estatística (digitado), classificação em duas colunas e tela dividida (janelas
  // transparentes para as câmeras do OBS). Movimentos medidos em D:\2026-11-30 13-42-02.mp4 (ranking 1,97–3,8 e saída 21,38;
  // duas colunas 132,5–134,7) e 13-55-19.mp4 (estatísticas 22,80). Uma de cada vez; o placar sai e volta.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const seasonName = (name, year) => [text(name).replace(/^campeonato brasileiro/i, 'Brasileirão'), year].filter(Boolean).join(' ');
  const teamOf = (game, side) => (game && game.teams && game.teams[side]) || {};
  function statsView(game, keys) {
    const P = window.Placar;
    const rows = (keys || []).slice(0, 6).map(key => P.model3StatSnapshot(game, { key })).filter(Boolean).map(stat => ({ label: upper(stat.label), home: text(stat.home), away: text(stat.away) }));
    if (!rows.length) return null;
    const match = game.match || {};
    const side = key => ({ name: upper(teamOf(game, key).name) || upper(teamOf(game, key).abbr), crest: text(teamOf(game, key).crest) });
    return { kind: 'stats', title: upper(seasonName(match.competition)), home: side('home'), away: side('away'), score: [Math.max(0, Math.floor(Number(match.scoreHome) || 0)), Math.max(0, Math.floor(Number(match.scoreAway) || 0))], rows };
  }
  // Ranking: título, nome da coluna, fonte e até 6 linhas (time do Banco ou nome livre + valor).
  function rankingView(request, game, catalog, year) {
    const teams = (catalog && catalog.teams) || [];
    const rows = (Array.isArray(request.rows) ? request.rows : []).slice(0, 6).filter(row => row && (text(row.teamId) || text(row.name))).map(row => {
      const team = teams.find(item => item.id === row.teamId) || teams.find(item => text(row.name) && upper(item.name) === upper(row.name)) || {};
      return { name: text(team.name) || text(row.name), crest: text(team.crest), value: text(row.value) };
    });
    if (!rows.length || !text(request.title)) return null;
    return { kind: 'ranking', season: seasonName((game && game.match && game.match.competition) || '', year) || text(request.title), title: upper(request.title), column: upper(request.column) || 'MÉDIA', source: upper(request.source), rows, crests: [text(teamOf(game, 'home').crest), text(teamOf(game, 'away').crest)] };
  }
  // Classificação em duas colunas: até 20 times (10 + 10); os do jogo em ciano.
  function columnsView(snapshot, game, competition, year, texts = {}) {
    if (!snapshot || !snapshot.pages || !snapshot.pages.length) return null;
    const playing = snapshot.highlightTeams === false ? new Set() : new Set(['home', 'away'].map(side => teamOf(game, side).catalogTeamId).filter(Boolean));
    const all = snapshot.pages.flat().slice(0, 20).map(row => ({ position: row.position, name: text(row.name) || text(row.abbr), crest: text(row.crest), stats: [row.p, row.j, row.w, row.d, row.l].map(value => Math.round(Number(value) || 0)), playing: playing.has(row.teamId) }));
    const half = Math.min(10, Math.ceil(all.length / 2));
    const group = text((snapshot.pageTitles || [])[0]).split(' · ').filter(part => part !== 'AO VIVO').slice(1).join(' ');
    return { kind: 'columns', season: text(texts.season) || seasonName(competition, year), title: text(texts.title) || group || (/AO VIVO/.test((snapshot.pageTitles || [])[0] || '') ? 'Ao vivo' : 'Classificação'), columns: [all.slice(0, half), all.slice(half)].filter(list => list.length) };
  }
  // Confronto direto (o mesmo retrato do Modelo TV) na tela de estatísticas: vitórias, empates, gols e os últimos jogos.
  function h2hView(view) {
    if (!view) return null;
    const rows = view.rows.map(([label, home, away]) => ({ label, home, away }));
    rows.splice(1, 0, { label: 'EMPATES', home: String(view.draws), away: String(view.draws) });
    const last = view.games[0];
    if (last) rows.push({ label: `ÚLTIMO JOGO · ${last.date} · ${last.a} ${last.hs} x ${last.as} ${last.b}`, home: '', away: '' });
    return { kind: 'stats', title: `CONFRONTO DIRETO · ${view.label}`, home: { name: view.home.name, crest: text(view.home.crest) }, away: { name: view.away.name, crest: text(view.away.crest) }, score: [view.rows[0][1], view.rows[0][2]], rows };
  }
  function scorersView(view, season) {
    if (!view || view.kind === 'corner') return null;
    return { kind: 'ranking', season, title: 'ARTILHARIA', column: 'GOLS', head: 'JOGADOR', source: '', rows: view.players.slice(0, 10).map(player => ({ name: player.name, crest: text(player.crest), value: String(player.goals), position: player.position })), crests: ['', ''] };
  }
  function groupsView(view, season) {
    if (!view) return null;
    return { kind: 'groups', season, groups: view.groups.slice(0, 12).map(group => ({ name: group.name, rows: group.rows.slice(0, 6).map(row => ({ name: text(row.name).length > 17 && text(row.abbr) ? row.abbr : row.name, crest: text(row.crest), p: row.p, j: row.j, sg: row.sg, zone: row.zone, playing: Boolean(row.live) })) })) };
  }
  // Copa: a chave (fases da esquerda e da direita até a final) ou os confrontos de uma fase, até 8 por página.
  // Linha de baixo de um confronto: a ida e a volta separadas (na ordem dos times da tela), a data do que falta e os
  // pênaltis. Jogo único: só a data ou os pênaltis (o placar já está ao lado).
  function legsNote(info, pair, whenText) {
    const pens = pair.home && pair.away && pair.home.penalties !== '' && pair.away.penalties !== '' ? `PÊNALTIS ${pair.home.penalties} x ${pair.away.penalties}` : '';
    const when = pair.winner ? '' : whenText(pair).replace(/^VOLTA · /, '');
    if (!info || info.legs !== 2) return [pens, when].filter(Boolean).join('  |  ');
    const leg = value => (value ? `${value.home} x ${value.away}` : '');
    const first = leg(info.leg1) || (info.leg2 ? '' : when);
    const second = leg(info.leg2) || (info.leg1 ? when || (pair.winner ? '' : 'A DEFINIR') : '');
    return [first ? `IDA ${first}` : '', second ? `VOLTA ${second}` : '', pens].filter(Boolean).join('  |  ');
  }
  // firstLeg: confrontos com a ida jogada e a volta por jogar (o número é o da ida, com a etiqueta).
  function cupView(snapshot, season, scoreText, whenText, firstLeg = new Set(), legs = new Map()) {
    if (!snapshot) return null;
    const slot = (item, room = 15, plain = false) => (item ? { name: text(item.name).length > room && text(item.abbr) ? upper(item.abbr) : upper(item.name || item.abbr), crest: text(item.crest), score: scoreText(plain ? { ...item, penalties: '' } : item) } : null);
    if (snapshot.kind === 'phase') {
      const pairs = [].concat(...snapshot.pages).map(pair => ({ home: slot(pair.home, 30, true), away: slot(pair.away, 30, true), winner: pair.winner || '', ida: firstLeg.has(pair.id), note: legsNote(legs.get(pair.id), pair, whenText) })).filter(pair => pair.home || pair.away);
      const pages = [];
      for (let i = 0; i < pairs.length; i += 8) pages.push(pairs.slice(i, i + 8));
      return pages.length ? { kind: 'phase', season, title: snapshot.phaseTitle, pages } : null;
    }
    const rounds = snapshot.rounds.map(round => ({ label: round.label, pairs: round.pairs.map(pair => ({ home: slot(pair.home), away: slot(pair.away), winner: pair.winner || '', ida: firstLeg.has(pair.id) })) }));
    return rounds.length ? { kind: 'bracket', season, rounds } : null;
  }
  // Lugar de cada confronto na chave: metade de cada lado, a final no meio.
  function bracketLayout(counts) {
    const n = counts.length;
    const columns = (n - 1) * 2 + 1;
    const gap = n >= 5 ? 14 : 26;
    const width = Math.min(290, (1840 - gap * (columns - 1)) / columns);
    const left = (1920 - (columns * width + (columns - 1) * gap)) / 2;
    const perSide = Math.max(1, Math.ceil((counts[0] || 1) / 2));
    const room = 760 / perSide;
    const height = Math.max(44, Math.min(96, room - 14));
    const centers = [Array.from({ length: perSide }, (_, i) => 270 + room * (i + 0.5))];
    for (let r = 1; r < n - 1; r += 1) { const before = centers[r - 1]; centers.push(Array.from({ length: Math.max(1, Math.ceil(before.length / 2)) }, (_, i) => (before[i * 2] + (before[i * 2 + 1] === undefined ? before[i * 2] : before[i * 2 + 1])) / 2)); }
    const x = (round, side) => left + (side ? columns - 1 - round : round) * (width + gap);
    const spots = [];
    for (let r = 0; r < n - 1; r += 1) {
      const half = Math.ceil(counts[r] / 2);
      for (let i = 0; i < counts[r]; i += 1) { const side = i >= half ? 1 : 0; const at = side ? i - half : i; spots.push({ round: r, index: i, side, x: x(r, side), y: centers[r][Math.min(at, centers[r].length - 1)] - height / 2 }); }
    }
    const middle = n > 1 ? (centers[n - 2][0] + centers[n - 2][centers[n - 2].length - 1]) / 2 : 620;
    spots.push({ round: n - 1, index: 0, side: 0, x: 960 - width / 2, y: middle - height / 2 });
    return { width, height, gap, spots };
  }
  function splitView(request) {
    const side = key => ({ place: upper(request[`${key}Place`]), name: upper(request[`${key}Name`]) });
    return { kind: 'split', left: side('left'), right: side('right') };
  }

  // ---- Movimentos (ms; medidos) ----
  function track(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      const [t1, v1] = points[i];
      if (t <= t1) { const [t0, v0] = points[i - 1]; return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0); }
    }
    return points[points.length - 1][1];
  }
  const M = {
    // Vinheta de abertura (ranking e duas colunas): fundo ciano, caixa azul e o campeonato, que encolhe até caber.
    cyan: [[30, 0], [50, 0.079], [70, 0.155], [90, 0.229], [110, 0.3], [130, 0.369], [150, 0.435], [170, 0.498], [190, 0.558], [210, 0.616], [230, 0.67], [250, 0.721], [270, 0.769], [290, 0.814], [310, 0.854], [330, 0.891], [350, 0.924], [370, 0.952], [390, 0.975], [410, 0.992], [430, 1]],
    boxIn: [[0, 0.78], [31.5, 0.805], [63, 0.829], [94.5, 0.851], [126, 0.871], [157.5, 0.89], [189, 0.907], [220.5, 0.922], [252, 0.935], [283.5, 0.948], [315, 0.958], [346.5, 0.968], [378, 0.976], [409.5, 0.982], [441, 0.988], [472.5, 0.992], [504, 0.995], [535.5, 0.998], [567, 0.999], [598.5, 1], [630, 1]],
    boxAlpha: [[0, 0], [20, 0.098], [40, 0.19], [60, 0.278], [80, 0.36], [100, 0.438], [120, 0.51], [140, 0.577], [160, 0.64], [180, 0.698], [200, 0.75], [220, 0.798], [240, 0.84], [260, 0.878], [280, 0.91], [300, 0.938], [320, 0.96], [340, 0.978], [360, 0.99], [380, 0.997], [400, 1]],
    word: [[60, 3.6], [72, 3.329], [84, 3.086], [96, 2.868], [108, 2.673], [120, 2.499], [132, 2.342], [144, 2.202], [156, 2.076], [168, 1.964], [180, 1.863], [192, 1.773], [204, 1.692], [216, 1.62], [228, 1.555], [240, 1.496], [252, 1.444], [264, 1.398], [276, 1.356], [288, 1.318], [300, 1.285], [312, 1.255], [324, 1.228], [336, 1.204], [348, 1.182], [360, 1.163], [372, 1.146], [384, 1.13], [396, 1.116], [408, 1.104], [420, 1.092], [432, 1.082], [444, 1.074], [456, 1.065], [468, 1.058], [480, 1.052], [492, 1.046], [504, 1.041], [516, 1.036], [528, 1.032], [540, 1.028], [552, 1.025], [564, 1.022], [576, 1.019], [588, 1.017], [600, 1.015], [612, 1.013], [624, 1.011], [636, 1.01], [648, 1.008], [660, 1.007], [672, 1.006], [684, 1.005], [696, 1.004], [708, 1.003], [720, 1.003], [732, 1.002], [744, 1.001], [756, 1.001], [768, 1], [780, 1]],
    wordAlpha: [[50, 0], [69, 0.069], [88, 0.137], [107, 0.203], [126, 0.268], [145, 0.332], [164, 0.393], [183, 0.453], [202, 0.511], [221, 0.567], [240, 0.621], [259, 0.673], [278, 0.723], [297, 0.77], [316, 0.815], [335, 0.856], [354, 0.895], [373, 0.93], [392, 0.96], [411, 0.985], [430, 1]],
    sweep: [[880, 1920], [889.5, 1920], [899, 1919.99], [908.5, 1919.94], [918, 1919.81], [927.5, 1919.53], [937, 1919.03], [946.5, 1918.2], [956, 1916.93], [965.5, 1915.08], [975, 1912.5], [984.5, 1909.02], [994, 1904.45], [1003.5, 1898.58], [1013, 1891.19], [1022.5, 1882.03], [1032, 1870.85], [1041.5, 1857.36], [1051, 1841.27], [1060.5, 1822.26], [1070, 1800], [1079.5, 1774.14], [1089, 1744.31], [1098.5, 1710.12], [1108, 1671.17], [1117.5, 1627.03], [1127, 1577.27], [1136.5, 1521.42], [1146, 1459.01], [1155.5, 1389.54], [1165, 1312.5], [1174.5, 1227.36], [1184, 1133.57], [1193.5, 1030.56], [1203, 917.748], [1212.5, 794.531], [1222, 660.288], [1231.5, 514.379], [1241, 356.148], [1250.5, 184.919], [1260, 0]],
    boxX: [[880, 416], [890.2, 415.999], [900.5, 415.991], [910.8, 415.952], [921, 415.848], [931.2, 415.63], [941.5, 415.233], [951.8, 414.578], [962, 413.574], [972.2, 412.115], [982.5, 410.078], [992.8, 407.33], [1003, 403.72], [1013.2, 399.087], [1023.5, 393.251], [1033.8, 386.021], [1044, 377.19], [1054.2, 366.54], [1064.5, 353.835], [1074.8, 338.826], [1085, 321.25], [1095.2, 300.831], [1105.5, 277.277], [1115.8, 250.282], [1126, 219.526], [1136.2, 184.677], [1146.5, 145.385], [1156.8, 101.287], [1167, 52.008], [1177.2, -2.843], [1187.5, -63.672], [1197.8, -130.898], [1208, -204.954], [1218.2, -286.288], [1228.5, -375.361], [1238.8, -472.651], [1249, -578.648], [1259.2, -693.855], [1269.5, -818.791], [1279.8, -953.991], [1290, -1100]],
    wordX: [[930, 0], [937.5, 0.263], [945, 1.05], [952.5, 2.362], [960, 4.2], [967.5, 6.562], [975, 9.45], [982.5, 12.862], [990, 16.8], [997.5, 21.263], [1005, 26.25], [1012.5, 31.763], [1020, 37.8], [1027.5, 44.363], [1035, 51.45], [1042.5, 59.062], [1050, 67.2], [1057.5, 75.862], [1065, 85.05], [1072.5, 94.763], [1080, 105], [1087.5, 115.763], [1095, 127.05], [1102.5, 138.862], [1110, 151.2], [1117.5, 164.062], [1125, 177.45], [1132.5, 191.363], [1140, 205.8], [1147.5, 220.763], [1155, 236.25], [1162.5, 252.263], [1170, 268.8], [1177.5, 285.862], [1185, 303.45], [1192.5, 321.562], [1200, 340.2], [1207.5, 359.363], [1215, 379.05], [1222.5, 399.262], [1230, 420]],
    slash: [[1170, 1480], [1185.8, 1349.62], [1201.5, 1239.07], [1217.2, 1145.34], [1233, 1065.86], [1248.8, 998.474], [1264.5, 941.337], [1280.2, 892.891], [1296, 851.813], [1311.8, 816.984], [1327.5, 787.453], [1343.2, 762.413], [1359, 741.182], [1374.8, 723.181], [1390.5, 707.917], [1406.2, 694.976], [1422, 684.002], [1437.8, 674.698], [1453.5, 666.809], [1469.2, 660.12], [1485, 654.449], [1500.8, 649.64], [1516.5, 645.563], [1532.2, 642.106], [1548, 639.174], [1563.8, 636.689], [1579.5, 634.581], [1595.2, 632.794], [1611, 631.279], [1626.8, 629.995], [1642.5, 628.906], [1658.2, 627.982], [1674, 627.199], [1689.8, 626.535], [1705.5, 625.972], [1721.2, 625.495], [1737, 625.09], [1752.8, 624.747], [1768.5, 624.456], [1784.2, 624.209], [1800, 624]],
    season: [[1300, 0], [1317.5, 0.098], [1335, 0.19], [1352.5, 0.278], [1370, 0.36], [1387.5, 0.438], [1405, 0.51], [1422.5, 0.577], [1440, 0.64], [1457.5, 0.698], [1475, 0.75], [1492.5, 0.798], [1510, 0.84], [1527.5, 0.878], [1545, 0.91], [1562.5, 0.938], [1580, 0.96], [1597.5, 0.978], [1615, 0.99], [1632.5, 0.997], [1650, 1]],
    crest: [[1230, 0], [1244.2, 0.152], [1258.5, 0.281], [1272.8, 0.391], [1287, 0.484], [1301.2, 0.563], [1315.5, 0.629], [1329.8, 0.686], [1344, 0.734], [1358.2, 0.775], [1372.5, 0.809], [1386.8, 0.838], [1401, 0.863], [1415.2, 0.884], [1429.5, 0.902], [1443.8, 0.917], [1458, 0.93], [1472.2, 0.941], [1486.5, 0.95], [1500.8, 0.958], [1515, 0.964], [1529.2, 0.97], [1543.5, 0.975], [1557.8, 0.979], [1572, 0.982], [1586.2, 0.985], [1600.5, 0.988], [1614.8, 0.99], [1629, 0.991], [1643.2, 0.993], [1657.5, 0.994], [1671.8, 0.995], [1686, 0.996], [1700.2, 0.997], [1714.5, 0.998], [1728.8, 0.998], [1743, 0.999], [1757.2, 0.999], [1771.5, 0.999], [1785.8, 1], [1800, 1]],
    row: [[0, 0], [14, 0.152], [28, 0.281], [42, 0.391], [56, 0.484], [70, 0.563], [84, 0.629], [98, 0.686], [112, 0.734], [126, 0.775], [140, 0.809], [154, 0.838], [168, 0.863], [182, 0.884], [196, 0.902], [210, 0.917], [224, 0.93], [238, 0.941], [252, 0.95], [266, 0.958], [280, 0.964], [294, 0.97], [308, 0.975], [322, 0.979], [336, 0.982], [350, 0.985], [364, 0.988], [378, 0.99], [392, 0.991], [406, 0.993], [420, 0.994], [434, 0.995], [448, 0.996], [462, 0.997], [476, 0.998], [490, 0.998], [504, 0.999], [518, 0.999], [532, 0.999], [546, 1], [560, 1]],
    rowText: [[160, 0], [171.5, 0.152], [183, 0.281], [194.5, 0.391], [206, 0.484], [217.5, 0.563], [229, 0.629], [240.5, 0.686], [252, 0.734], [263.5, 0.775], [275, 0.809], [286.5, 0.838], [298, 0.863], [309.5, 0.884], [321, 0.902], [332.5, 0.917], [344, 0.93], [355.5, 0.941], [367, 0.95], [378.5, 0.958], [390, 0.964], [401.5, 0.97], [413, 0.975], [424.5, 0.979], [436, 0.982], [447.5, 0.985], [459, 0.988], [470.5, 0.99], [482, 0.991], [493.5, 0.993], [505, 0.994], [516.5, 0.995], [528, 0.996], [539.5, 0.997], [551, 0.998], [562.5, 0.998], [574, 0.999], [585.5, 0.999], [597, 0.999], [608.5, 1], [620, 1]],
    columnRow: [[0, 0], [17.5, 0.152], [35, 0.281], [52.5, 0.391], [70, 0.484], [87.5, 0.563], [105, 0.629], [122.5, 0.686], [140, 0.734], [157.5, 0.775], [175, 0.809], [192.5, 0.838], [210, 0.863], [227.5, 0.884], [245, 0.902], [262.5, 0.917], [280, 0.93], [297.5, 0.941], [315, 0.95], [332.5, 0.958], [350, 0.964], [367.5, 0.97], [385, 0.975], [402.5, 0.979], [420, 0.982], [437.5, 0.985], [455, 0.988], [472.5, 0.99], [490, 0.991], [507.5, 0.993], [525, 0.994], [542.5, 0.995], [560, 0.996], [577.5, 0.997], [595, 0.998], [612.5, 0.998], [630, 0.999], [647.5, 0.999], [665, 0.999], [682.5, 1], [700, 1]],
    out: [[0, 1], [22.5, 0.893], [45, 0.789], [67.5, 0.688], [90, 0.59], [112.5, 0.496], [135, 0.406], [157.5, 0.32], [180, 0.24], [202.5, 0.165], [225, 0.097], [247.5, 0.04], [270, 0]],
    // Estatísticas: o azul varre da esquerda, depois a coluna do meio, os escudos e os nomes.
    sweepIn: [[0, 0], [10.7, 6.258], [21.3, 24.462], [32, 53.76], [42.7, 93.298], [53.3, 142.222], [64, 199.68], [74.7, 264.818], [85.3, 336.782], [96, 414.72], [106.7, 497.778], [117.3, 585.102], [128, 675.84], [138.7, 769.138], [149.3, 864.142], [160, 960], [170.7, 1055.86], [181.3, 1150.86], [192, 1244.16], [202.7, 1334.9], [213.3, 1422.22], [224, 1505.28], [234.7, 1583.22], [245.3, 1655.18], [256, 1720.32], [266.7, 1777.78], [277.3, 1826.7], [288, 1866.24], [298.7, 1895.54], [309.3, 1913.74], [320, 1920]],
    barIn: [[0, 0], [8.7, 6.258], [17.3, 24.462], [26, 53.76], [34.7, 93.298], [43.3, 142.222], [52, 199.68], [60.7, 264.818], [69.3, 336.782], [78, 414.72], [86.7, 497.778], [95.3, 585.102], [104, 675.84], [112.7, 769.138], [121.3, 864.142], [130, 960], [138.7, 1055.86], [147.3, 1150.86], [156, 1244.16], [164.7, 1334.9], [173.3, 1422.22], [182, 1505.28], [190.7, 1583.22], [199.3, 1655.18], [208, 1720.32], [216.7, 1777.78], [225.3, 1826.7], [234, 1866.24], [242.7, 1895.54], [251.3, 1913.74], [260, 1920]],
    mid: [[110, 0], [123.7, 0.003], [137.3, 0.013], [151, 0.028], [164.7, 0.049], [178.3, 0.074], [192, 0.104], [205.7, 0.138], [219.3, 0.175], [233, 0.216], [246.7, 0.259], [260.3, 0.305], [274, 0.352], [287.7, 0.401], [301.3, 0.45], [315, 0.5], [328.7, 0.55], [342.3, 0.599], [356, 0.648], [369.7, 0.695], [383.3, 0.741], [397, 0.784], [410.7, 0.825], [424.3, 0.862], [438, 0.896], [451.7, 0.926], [465.3, 0.951], [479, 0.972], [492.7, 0.987], [506.3, 0.997], [520, 1]],
    side: [[300, 0], [313, 0.152], [326, 0.281], [339, 0.391], [352, 0.484], [365, 0.563], [378, 0.629], [391, 0.686], [404, 0.734], [417, 0.775], [430, 0.809], [443, 0.838], [456, 0.863], [469, 0.884], [482, 0.902], [495, 0.917], [508, 0.93], [521, 0.941], [534, 0.95], [547, 0.958], [560, 0.964], [573, 0.97], [586, 0.975], [599, 0.979], [612, 0.982], [625, 0.985], [638, 0.988], [651, 0.99], [664, 0.991], [677, 0.993], [690, 0.994], [703, 0.995], [716, 0.996], [729, 0.997], [742, 0.998], [755, 0.998], [768, 0.999], [781, 0.999], [794, 0.999], [807, 1], [820, 1]],
    head: [[380, 0], [394.2, 0.152], [408.5, 0.281], [422.8, 0.391], [437, 0.484], [451.2, 0.563], [465.5, 0.629], [479.8, 0.686], [494, 0.734], [508.2, 0.775], [522.5, 0.809], [536.8, 0.838], [551, 0.863], [565.2, 0.884], [579.5, 0.902], [593.8, 0.917], [608, 0.93], [622.2, 0.941], [636.5, 0.95], [650.8, 0.958], [665, 0.964], [679.2, 0.97], [693.5, 0.975], [707.8, 0.979], [722, 0.982], [736.2, 0.985], [750.5, 0.988], [764.8, 0.99], [779, 0.991], [793.2, 0.993], [807.5, 0.994], [821.8, 0.995], [836, 0.996], [850.2, 0.997], [864.5, 0.998], [878.8, 0.998], [893, 0.999], [907.2, 0.999], [921.5, 0.999], [935.8, 1], [950, 1]]
  };
  const OUT_MS = 270;
  const enterMs = view => ({ stats: 1000, ranking: 2100, columns: 2600, split: 500, groups: 2500, phase: 2500, bracket: 2700 }[view.kind] || 600);
  const rowStart = i => 1300 + i * 35;
  const columnStart = (column, i) => 1730 - 530 + column * 340 + i * 45;

  window.PlacarSportvScreenRules = { statsView, rankingView, columnsView, splitView, h2hView, scorersView, groupsView, cupView, legsNote, bracketLayout, seasonName, track, M, OUT_MS, enterMs };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(0, w)}px`, height: `${Math.max(0, h)}px` }); return node; };
  const now = () => performance.now();
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  let el = null;
  let view = null;
  let start = 0;
  let leaveAt = 0;
  let timer = 0;
  let raf = 0;
  let next = 0;
  let frozen = null;
  let gameId = null;
  let page = 0;
  let source = '';
  let memory = null;
  let request = {};
  let onChange = null;

  function label(parent, className, value, x, y, w, h, size) {
    const node = box(make(className, parent), x, y, w, h);
    Object.assign(node.style, { lineHeight: `${h}px`, fontSize: `${size}px` });
    const inner = make('', node, 'span');
    inner.textContent = value;
    const squeeze = () => { inner.style.transform = ''; inner.style.transformOrigin = ''; if (inner.scrollWidth > w) { inner.style.transformOrigin = '0 50%'; inner.style.transform = `scaleX(${(w / inner.scrollWidth).toFixed(3)})`; } };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    return node;
  }
  function crest(parent, src, x, y, w, h) {
    const img = make('sptv-sc-crest', parent, 'img');
    img.referrerPolicy = 'no-referrer';
    box(img, x, y, w, h);
    if (!src) { img.style.display = 'none'; return img; }
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else img.style.display = 'none'; };
    img.src = src;
    return img;
  }
  // Vinheta de abertura e fundo: comuns ao ranking e às duas colunas.
  function buildIntro() {
    el.bg = make('sptv-sc-bg', el.node);
    el.body = box(make('', el.node), 0, 0, 1920, 1080);
    el.cyan = make('sptv-sc-cyan', el.node);
    el.box = box(make('sptv-sc-box', el.node), 416, 248, 1080, 600);
    el.word = label(el.box, 'sptv-sc-word', view.season, 36, 200, 1008, 200, 232);
    el.slash = box(make('sptv-sc-slash', el.body), 0, view.kind === 'ranking' ? 82 : 82, 70, 92);
    el.season = label(el.body, 'sptv-sc-season', view.season, 744, view.kind === 'ranking' ? 74 : 68, 900, 108, 88);
  }
  function paintIntro(t) {
    const sweep = t < 880 ? 1920 : track(M.sweep, t);
    const cyan = track(M.cyan, t);
    box(el.cyan, 0, 0, sweep, 1080);
    el.cyan.style.opacity = cyan.toFixed(3);
    el.bg.style.opacity = t >= 860 ? '1' : '0';
    box(el.box, track(M.boxX, t), 248, 1080, 600);
    el.box.style.opacity = t < 1290 ? track(M.boxAlpha, t).toFixed(3) : '0';
    el.box.style.transform = t < 640 ? `scale(${track(M.boxIn, t).toFixed(3)})` : '';
    el.word.style.transform = `translateX(${track(M.wordX, t).toFixed(1)}px) scale(${track(M.word, t).toFixed(3)})`;
    el.word.style.opacity = track(M.wordAlpha, t).toFixed(3);
    // Depois da varredura, a caixa só aparece dentro do que ainda está ciano.
    el.box.style.clipPath = t > 1000 ? `inset(0 ${Math.max(0, track(M.boxX, t) + 1080 - sweep).toFixed(0)}px 0 0)` : '';
    el.body.style.clipPath = t < 1260 ? `inset(0 0 0 ${sweep.toFixed(0)}px)` : '';
    el.body.style.opacity = t >= 1150 ? '1' : '0';
    el.slash.style.left = `${track(M.slash, t).toFixed(1)}px`;
    const season = track(M.season, t);
    el.season.style.opacity = season > 0 ? '1' : '0';
    el.season.style.clipPath = `inset(0 0 0 ${((1 - season) * 30).toFixed(1)}%)`;
  }
  const BUILD = {
    stats() {
      el.bg = make('sptv-sc-blue', el.node);
      el.bar = make('sptv-sc-bar', el.node);
      el.mid = make('sptv-sc-mid', el.node);
      el.midIn = box(make('', el.mid), 0, 0, 764, 1080);
      el.headIn = box(make('', el.midIn), 0, 0, 764, 260);
      label(el.headIn, 'sptv-sc-medium is-center', view.title, 20, 108, 724, 50, 33).style.letterSpacing = '3px';
      const score = label(el.headIn, 'sptv-sc-medium is-center', '', 0, 160, 764, 90, 70).firstChild;
      score.append(`${view.score[0]} `);
      make('sptv-sc-x', score, 'b').textContent = 'x';
      score.append(` ${view.score[1]}`);
      const step = Math.min(97, 620 / view.rows.length);
      view.rows.forEach((row, i) => {
        const node = box(make(`sptv-sc-stat${i % 2 ? '' : ' is-alt'}`, el.midIn), 16, 386 + i * step, 732, step - 9);
        label(node, 'sptv-sc-bold', row.home, 18, 0, 130, step - 9, 46);
        label(node, 'sptv-sc-italic is-center is-green', row.label, 150, 0, 432, step - 9, 39);
        label(node, 'sptv-sc-bold is-right', row.away, 584, 0, 130, step - 9, 46);
      });
      el.names = [label(el.node, 'sptv-sc-italic is-cyan is-right', view.home.name, 40, 158, 526, 90, 74), label(el.node, 'sptv-sc-italic is-cyan', view.away.name, 1360, 158, 520, 90, 74)];
      el.crests = [crest(el.node, view.home.crest, 68, 350, 440, 560), crest(el.node, view.away.crest, 1410, 350, 440, 560)];
    },
    ranking() {
      buildIntro();
      el.crests = [crest(el.body, view.crests[0], -130, 300, 640, 640), crest(el.body, view.crests[1], 1410, 300, 640, 640)];
      el.rows = [];
      const add = (className, y, h, fill) => { const node = box(make(`sptv-sc-rank ${className}`, el.body), 572, y, 764, h); const inner = box(make('', node), 0, 0, 764, h); fill(inner, h); el.rows.push({ node, inner, y, h }); };
      add('is-title', 222, 68, (node, h) => label(node, 'sptv-sc-pop is-ink is-center', view.title, 20, 0, 724, h, 43));
      add('is-head', 290, 66, (node, h) => { label(node, 'sptv-sc-pop', view.head || 'TIME', 34, 0, 300, h, 42); label(node, 'sptv-sc-pop is-right', view.column, 400, 0, 330, h, 42); });
      const step = Math.min(93, 620 / view.rows.length);
      const k = step / 93;
      view.rows.forEach((row, i) => add(i % 2 ? 'is-alt' : '', 358 + i * step, step + 0.5, (node, h) => { if (row.position) label(node, 'sptv-sc-reg is-center is-soft', `${row.position}º`, 8, 0, 64, h, 36 * k + 4); const x = row.position ? 78 : 14; crest(node, row.crest, x, 14 * k, 64 * k, 64 * k); label(node, 'sptv-sc-black', row.name, x + 100, 0, row.position ? 440 : 400, h, 44 * k + 2); label(node, 'sptv-sc-pop is-right', row.value, 480, 0, 250, h, 50 * k + 2); }));
      if (view.source) el.source = label(el.body, 'sptv-sc-medium is-center', `FONTE: ${view.source}`, 560, 358 + view.rows.length * step + 34, 790, 60, 28);
    },
    columns() {
      buildIntro();
      el.sub = label(el.body, 'sptv-sc-medium is-center', view.title, 560, 166, 800, 76, 50);
      el.rows = [];
      const heads = [['POS', 18, 110], ['TIME', 168, 120], ['PTS', 396, 70], ['J', 480, 46], ['V', 552, 50], ['E', 626, 46], ['D', 700, 50]];
      view.columns.forEach((list, column) => {
        const x = view.columns.length > 1 ? [150, 972][column] : 568;
        const head = box(make('sptv-sc-col', el.body), x, 286, 784, 60);
        heads.forEach(([name, a, b]) => label(head, `sptv-sc-medium${name === 'TIME' ? '' : ' is-center'}`, name, a, 0, b, 60, 24));
        el.rows.push({ node: head, at: columnStart(column, 0) });
        list.forEach((row, i) => {
          const node = box(make(`sptv-sc-col${row.playing ? ' is-playing' : i % 2 ? '' : ' is-alt'}`, el.body), x, 346 + i * 61.6, 784, 61.8);
          label(node, 'sptv-sc-reg is-center', `${row.position}º`, 18, 0, 70, 61, 30);
          crest(node, row.crest, 98, 5, 52, 52);
          label(node, 'sptv-sc-italic sptv-sc-team', row.name, 168, 0, 220, 61, 34);
          row.stats.forEach((value, k) => label(node, k ? 'sptv-sc-medium is-center' : 'sptv-sc-pop sptv-sc-team is-center', String(value), k ? [0, 480, 552, 626, 700][k] : 396, 0, k ? 48 : 70, 61, k ? 26 : 29));
          el.rows.push({ node, at: columnStart(column, i + 1) });
        });
      });
    },
    groups() {
      buildIntro();
      el.sub = label(el.body, 'sptv-sc-medium is-center', 'Fase de grupos', 560, 166, 800, 76, 50);
      el.rows = [];
      const count = view.groups.length;
      const cols = count <= 2 ? count : count <= 4 ? 2 : count <= 6 ? 3 : 4;
      const lines = Math.ceil(count / cols);
      const most = Math.max(...view.groups.map(group => group.rows.length));
      const width = Math.min(700, (1800 - 24 * (cols - 1)) / cols);
      const left = (1920 - (cols * width + 24 * (cols - 1))) / 2;
      const rowH = Math.min(75, (780 / lines - 80) / most);
      const small = Math.min(1, rowH / 60);
      view.groups.forEach((group, g) => {
        const x = left + (g % cols) * (width + 24);
        const y = 262 + Math.floor(g / cols) * (56 + most * rowH + 24);
        const head = box(make('sptv-sc-ghead', el.body), x, y, width, 56);
        label(head, 'sptv-sc-italic is-ink', group.name, 18, 0, width - 200, 56, 38);
        ['P', 'J', 'SG'].forEach((name, k) => label(head, 'sptv-sc-bold is-ink is-center', name, width - 176 + k * 58, 0, 58, 56, 30));
        el.rows.push({ node: head, at: 1250 + g * 60 });
        group.rows.forEach((row, i) => {
          const node = box(make(`sptv-sc-col${row.playing ? ' is-playing' : i % 2 ? '' : ' is-alt'}`, el.body), x, y + 56 + i * rowH, width, rowH + 0.5);
          box(make('', node), 0, 0, 8, rowH + 0.5).style.background = row.zone || 'transparent';
          crest(node, row.crest, 20, rowH * 0.15, rowH * 0.7, rowH * 0.7);
          label(node, 'sptv-sc-medium', row.name, 28 + rowH * 0.75, 0, width - 214 - rowH * 0.75, rowH, 29 * small);
          [row.p, row.j, row.sg].forEach((value, k) => label(node, `sptv-sc-pop is-center${k ? '' : ' sptv-sc-team'}`, String(value), width - 176 + k * 58, 0, 58, rowH, 28 * small));
          el.rows.push({ node, at: 1300 + g * 60 + i * 45 });
        });
      });
    },
    phase() {
      buildIntro();
      const pairs = view.pages[page];
      el.sub = label(el.body, 'sptv-sc-medium is-center', view.pages.length > 1 ? `${view.title} (${page + 1}/${view.pages.length})` : view.title, 460, 166, 1000, 76, 50);
      el.rows = [];
      const cols = pairs.length > 4 ? 2 : 1;
      const width = cols === 2 ? 850 : 1200;
      pairs.forEach((pair, i) => {
        const x = (1920 - (cols * width + (cols - 1) * 30)) / 2 + (i % cols) * (width + 30);
        const y = 280 + Math.floor(i / cols) * 184;
        const node = box(make('sptv-sc-col is-alt', el.body), x, y, width, 166);
        ['home', 'away'].forEach((side, k) => {
          const team = pair[side];
          crest(node, team ? team.crest : '', 18, 8 + k * 58, 50, 50);
          label(node, `sptv-sc-pop${pair.winner === side ? ' sptv-sc-team' : ''}`, team ? team.name : 'A DEFINIR', 86, 4 + k * 58, width - 260, 58, 34);
          label(node, `sptv-sc-pop is-right${pair.ida ? ' is-ida' : ''}`, team ? team.score : '', width - 170, 4 + k * 58, 146, 58, 36);
        });
        label(node, 'sptv-sc-italic is-cyan', pair.note || (pair.winner ? 'CLASSIFICADO' : ''), 20, 124, width - 40, 38, 28);
        el.rows.push({ node, at: 1300 + i * 70 });
      });
    },
    bracket() {
      buildIntro();
      el.rows = [];
      const counts = view.rounds.map(round => round.pairs.length);
      const layout = bracketLayout(counts);
      const spotOf = (round, index) => layout.spots.find(spot => spot.round === round && spot.index === index);
      const line = (x, y, w, h, at) => { el.rows.push({ node: box(make('sptv-sc-line', el.body), x, y, Math.max(2, w), Math.max(2, h)), at }); };
      view.rounds.forEach((round, r) => {
        const half = Math.ceil(counts[r] / 2);
        round.pairs.forEach((pair, i) => {
          const spot = spotOf(r, i);
          const at = 1280 + r * 160 + (i % Math.max(1, half)) * 40;
          const node = box(make('sptv-sc-tie', el.body), spot.x, spot.y, layout.width, layout.height);
          const h = layout.height / 2;
          ['home', 'away'].forEach((side, k) => {
            const team = pair[side];
            const row = box(make(`sptv-sc-slot${k ? ' is-low' : ''}${pair.winner && pair.winner !== side ? ' is-out' : ''}`, node), 0, k * h, layout.width, h);
            crest(row, team ? team.crest : '', 6, 3, h - 6, h - 6);
            label(row, 'sptv-sc-italic', team ? team.name : 'A DEFINIR', h + 8, 0, layout.width - h - (team && team.score.length > 3 ? 100 : 58), h, h * 0.68);
            label(row, `sptv-sc-pop is-right ${pair.ida ? 'is-ida' : 'is-cyan'}`, team ? team.score : '', layout.width - 100, 0, 90, h, h * 0.56);
          });
          if (pair.ida) label(node, 'sptv-sc-italic is-ida is-center', 'IDA', layout.width - 96, h / 2, 52, h, h * 0.5);
          el.rows.push({ node, at });
          // Linha até a próxima fase.
          if (r < view.rounds.length - 1) {
            const to = spotOf(r + 1, r === view.rounds.length - 2 ? 0 : Math.floor(i / 2));
            if (to) {
              const y1 = spot.y + layout.height / 2;
              const y2 = to.y + layout.height / 2;
              const right = !spot.side;
              const x1 = right ? spot.x + layout.width : spot.x - layout.gap / 2;
              const joint = right ? spot.x + layout.width + layout.gap / 2 : spot.x - layout.gap / 2;
              line(x1, y1 - 1, layout.gap / 2, 2, at + 120);
              line(joint - 1, Math.min(y1, y2) - 1, 2, Math.abs(y2 - y1) + 2, at + 160);
              line(right ? joint : joint - layout.gap / 2, y2 - 1, layout.gap / 2, 2, at + 200);
            }
          }
        });
        const first = spotOf(r, 0);
        const heads = r === view.rounds.length - 1 ? [first.x] : [first.x, spotOf(r, counts[r] - 1).x];
        [...new Set(heads)].forEach(x => { const head = box(make('sptv-sc-ghead', el.body), x, 212, layout.width, 42); label(head, 'sptv-sc-italic is-ink is-center', round.label, 6, 0, layout.width - 12, 42, 30); el.rows.push({ node: head, at: 1260 + r * 160 }); });
      });
    },
    split() {
      // Quatro faixas em volta das duas janelas (46 e 976, 900 × 504): o que está atrás no OBS aparece nelas.
      el.parts = [[0, 0, 1920, 288], [0, 792, 1920, 288], [0, 288, 46, 504], [946, 288, 30, 504], [1876, 288, 44, 504]].map(r => box(make('sptv-sc-mid', el.node), ...r));
      [['left', 46], ['right', 976]].forEach(([key, x]) => {
        label(el.node, 'sptv-sc-italic is-cyan is-center', view[key].place, x, 238, 900, 48, 30).style.letterSpacing = '3px';
        if (view[key].name) { const bar = box(make('sptv-sc-cyan', el.node), x, 792, 520, 50); label(bar, 'sptv-sc-italic is-ink', view[key].name, 42, 0, 450, 50, 36); }
      });
    }
  };
  const PAINT = {
    stats(t) {
      box(el.bg, 0, 0, track(M.sweepIn, t), 1080);
      box(el.bar, 0, 0, track(M.barIn, t), 30);
      box(el.mid, 576, 0, t > 110 ? 764 * track(M.mid, t) : 0, 1080);
      const side = track(M.side, t);
      el.crests.forEach((img, i) => { img.style.transform = `translateX(${((1 - side) * (i ? 520 : -520)).toFixed(1)}px)`; img.style.opacity = side > 0 ? '1' : '0'; });
      const head = track(M.head, t);
      el.names.forEach(node => { node.style.transform = `translateY(${((head - 1) * 120).toFixed(1)}px)`; node.style.opacity = head > 0 ? '1' : '0'; });
      el.headIn.style.transform = `translateY(${((head - 1) * 100).toFixed(1)}px)`;
      el.headIn.style.opacity = head.toFixed(3);
    },
    ranking(t) {
      paintIntro(t);
      const crests = track(M.crest, t);
      el.crests.forEach((img, i) => { img.style.transform = `translateX(${((1 - crests) * (i ? -190 : 190)).toFixed(1)}px)`; img.style.opacity = crests > 0 ? '1' : '0'; });
      el.rows.forEach((row, i) => {
        const age = t - rowStart(i);
        const k = age > 0 ? track(M.row, age) : 0;
        box(row.node, 572 + 382 * (1 - k), row.y, 764 * k, row.h);
        row.inner.style.left = `${(-382 * (1 - k)).toFixed(1)}px`;
        const shown = track(M.rowText, age);
        row.inner.style.transform = `translateY(${((shown - 1) * row.h).toFixed(1)}px)`;
      });
      if (el.source) el.source.style.opacity = track([[1900, 0], [2100, 1]], t).toFixed(3);
    },
    columns(t) {
      paintIntro(t);
      if (el.sub) el.sub.style.opacity = track([[1300, 0], [1450, 1]], t).toFixed(3);
      el.rows.forEach(row => { const age = t - row.at; row.node.style.visibility = age > 0 ? '' : 'hidden'; row.node.style.clipPath = `inset(0 ${((1 - track(M.columnRow, age)) * 100).toFixed(1)}% 0 0)`; });
    },
    groups(t) { PAINT.columns(t); },
    phase(t) { PAINT.columns(t); },
    bracket(t) { PAINT.columns(t); },
    split(t) { el.node.style.opacity = Math.min(1, t / 300).toFixed(3); }
  };
  function frame() {
    if (!el) return;
    const t = frozen ? frozen.t : now() - start;
    el.node.style.visibility = t < 0 ? 'hidden' : '';
    if (t >= 0) PAINT[view.kind](t);
    const out = frozen ? frozen.out : leaveAt ? now() - leaveAt : -1;
    if (!frozen && out >= OUT_MS) { end(); return; }
    if (out >= 0) el.node.style.opacity = track(M.out, out).toFixed(3);
    else if (view.kind !== 'split') el.node.style.opacity = '1';
  }
  const moving = () => leaveAt || now() - start < enterMs(view) + 100;
  function loop() {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    const step = () => { if (!el) return; frame(); if (el && moving()) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    timer = setInterval(() => { if (!el) clearInterval(timer); else if (moving()) frame(); }, 100);
  }
  function end() {
    clearTimeout(next);
    clearInterval(timer);
    cancelAnimationFrame(raf);
    const was = Boolean(el);
    if (el) el.node.remove();
    el = null;
    view = null;
    leaveAt = 0;
    frozen = null;
    source = '';
    if (was && onChange) onChange();
  }
  function hide(animated) {
    if (!el) return;
    if (!animated) { end(); return; }
    if (leaveAt) return;
    clearTimeout(next);
    leaveAt = now();
    loop();
  }
  function build() {
    const root = document.getElementById('sportvScreenRoot');
    if (!root) return false;
    if (el) el.node.remove();
    el = { node: make(`sptv-sc is-${view.kind}`, root) };
    BUILD[view.kind]();
    return true;
  }
  const seasonOf = (req, game, state) => { const id = req.competitionId || (game.match && game.match.catalogCompetitionId) || ''; const competition = ((state.catalog && state.catalog.competitions) || []).find(item => item.id === id); return seasonName(competition ? competition.name : (game.match && game.match.competition) || '', new Date().getFullYear()); };
  const READ = {
    stats: (req, game) => statsView(game, req.keys),
    ranking: (req, game, state) => rankingView(req, game, state.catalog, new Date().getFullYear()),
    columns: (req, game, state) => {
      const S = window.PlacarStandings;
      const id = req.competitionId || (game.match && game.match.catalogCompetitionId) || '';
      const competition = ((state.catalog && state.catalog.competitions) || []).find(item => item.id === id);
      return columnsView(S ? S.tableSnapshot(state.catalog, { ...req, kind: 'full', mode: 'all', groupId: req.groupId === 'grid' ? '' : req.groupId }, game, state.liveRounds || {}, { detail: true }) : null, game, competition && competition.name, new Date().getFullYear(), { season: req.season, title: req.heading });
    },
    split: req => splitView(req),
    h2h: (req, game) => (window.PlacarGeoH2hRules ? h2hView(window.PlacarGeoH2hRules.h2hView(game, req)) : null),
    scorers: (req, game, state) => (window.PlacarGeoScorersRules ? scorersView(window.PlacarGeoScorersRules.scorersView(game, state.catalog, req), seasonOf(req, game, state)) : null),
    groups: (req, game, state) => (req.groupId === 'grid' && window.PlacarGeoGroupsRules ? groupsView(window.PlacarGeoGroupsRules.groupsView(state.catalog, req, game, state.liveRounds), seasonOf(req, game, state)) : null),
    cup: (req, game, state) => {
      const K = window.PlacarKnockout;
      const R = window.PlacarGeoCupRules;
      const stored = ((state.catalog && state.catalog.competitions) || []).find(item => item.id === req.competitionId);
      if (!K || !R || !stored) return null;
      const competition = K.liveKnockout ? K.liveKnockout(stored, game, state.catalog) : stored;
      const snapshot = req.kind === 'phase' ? K.phaseSnapshot(competition, state.catalog, req.phase, req.tieIds || []) : R.geoBracketSnapshot(competition, state.catalog, req.from || '');
      const phases = K.resolveKnockout(competition, state.catalog).phases;
      return cupView(snapshot, seasonOf(req, game, state), R.scoreText, R.whenText, new Set(phases.flatMap(phase => (phase.legs === 2 ? phase.ties.filter(tie => tie.leg1 && !tie.leg2 && !tie.result.winnerId).map(tie => tie.id) : []))), new Map(phases.flatMap(phase => phase.ties.map(tie => [tie.id, { legs: phase.legs, leg1: tie.leg1 || null, leg2: tie.leg2 || null }]))));
    }
  };

  // Cada página fica o tempo pedido; a última sai (ou fica, se fixa).
  function schedule(wait) {
    clearTimeout(next);
    const last = !view.pages || page >= view.pages.length - 1;
    if (last && request.fixed) return;
    next = setTimeout(() => { if (last) hide(true); else go(page + 1); }, wait + Math.max(1, Number(request.seconds) || 10) * 1000);
  }
  function go(index) {
    if (!el || leaveAt || !view.pages || index < 0 || index >= view.pages.length || index === page) return;
    page = index;
    build();
    start = now() - 1250; // só as linhas entram de novo
    schedule(1200);
    frame();
    loop();
  }

  // requests: { stats, ranking, columns, split }. Os números mudando no ar, a tela redesenha parada.
  function update(requests, game, state) {
    onChange = state.onChange || onChange;
    const ids = Object.fromEntries(Object.keys(READ).map(key => [key, Number((requests[key] || {}).id) || 0]));
    if (!state.active || !game) { memory = ids; if (el) end(); return; }
    if (el && (game.id !== gameId || state.blocked)) end();
    // Outra tela cheia saindo: o pedido espera a vez.
    if (state.defer && !el) return;
    const first = memory === null;
    const previous = memory || {};
    memory = ids;
    let shown = false;
    Object.keys(READ).forEach(key => {
      const req = requests[key] || {};
      const changed = first ? req.action === 'show' && req.fixed && ids[key] : ids[key] && ids[key] !== previous[key];
      if (!changed) return;
      if (req.action !== 'show') { if (source === key) hide(true); return; }
      if (state.blocked) return;
      const fresh = READ[key](req, game, state);
      if (!fresh) return;
      view = fresh;
      request = req;
      source = key;
      gameId = game.id;
      leaveAt = 0;
      page = 0;
      if (!build()) { view = null; return; }
      start = now() + (first ? -enterMs(view) - 200 : state.covered ? 450 : 0);
      clearTimeout(next);
      schedule(enterMs(view));
      frame();
      loop();
      shown = true;
    });
    if (shown) { if (onChange) onChange(); return; }
    if (el && !leaveAt && !moving()) {
      const fresh = READ[source](request, game, state);
      if (fresh && JSON.stringify(fresh) !== JSON.stringify(view)) { view = fresh; page = Math.min(page, view.pages ? view.pages.length - 1 : 0); build(); frame(); }
    }
  }

  window.PlacarSportvScreens = {
    update, hide,
    busy: () => Boolean(el),
    page: step => go(page + (Number(step) < 0 ? -1 : 1)),
    freeze: (t, out = -1) => { frozen = t === null ? null : { t, out }; frame(); if (t === null) loop(); },
    debug: () => ({ kind: view ? view.kind : null, source, leaving: Boolean(leaveAt) })
  };
})();

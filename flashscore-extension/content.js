(function () {
  'use strict';

  let lastToken = '';
  let lastSentAt = 0;
  let scheduled = 0;

  function clean(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function firstText(root, selectors) {
    for (const selector of selectors) {
      const element = root && root.querySelector(selector);
      const value = clean(element && element.textContent);
      if (value) return value;
    }
    return '';
  }

  function extractEntityId(href, pattern) {
    const match = clean(href).match(pattern);
    return match ? match[1] : '';
  }

  function teamData(duel, side) {
    const block = duel && duel.querySelector(`.duelParticipant__${side}`);
    if (!block) return { name: '', crest: '', externalId: '' };
    const name = firstText(block, [
      '.participant__participantNameWrapper .participant__participantName a',
      '.participant__participantNameWrapper a',
      '.participant__participantName'
    ]);
    const image = block.querySelector('img.participant__image, img');
    const link = block.querySelector('a[href*="/equipe/" i], a[href*="/team/" i]');
    const href = link && (link.getAttribute && link.getAttribute('href') || link.href);
    const externalId = extractEntityId(href, /\/(?:equipe|team)\/[^/?#]+\/([a-z0-9]+)\/?/i);
    return { name, crest: image ? clean(image.currentSrc || image.src) : '', externalId };
  }

  function scoreData(duel) {
    const wrapper = duel && duel.querySelector('.duelParticipant__score .detailScore__wrapper');
    if (!wrapper) return { home: null, away: null };
    const direct = [...wrapper.children]
      .map(element => clean(element.textContent))
      .filter(value => /^\d+$/.test(value))
      .map(Number);
    if (direct.length >= 2) return { home: direct[0], away: direct[direct.length - 1] };
    const numbers = clean(wrapper.textContent).match(/\d+/g) || [];
    return numbers.length >= 2 ? { home: Number(numbers[0]), away: Number(numbers[numbers.length - 1]) } : { home: null, away: null };
  }

  function aggregateData(duel) {
    const sources = [
      clean(duel && duel.textContent),
      clean(document.body && document.body.innerText),
      clean(document.body && document.body.textContent)
    ];
    for (const source of sources) {
      const result = source.match(/(?:resultado\s+do\s+primeiro\s+jogo|first\s+leg(?:\s+result)?)\s*:?\s*(\d+)\s*[-–—:]\s*(\d+)/i);
      if (result) return { home: Number(result[1]), away: Number(result[2]), source: clean(result[0]) };
    }
    return { home: null, away: null, source: '' };
  }

  function redCardData(homeName = '', awayName = '') {
    const rows = [...document.querySelectorAll('.smv__participantRow, [class*="participantRow"]')];
    const summaryLoaded = document.querySelector('.smv__verticalSections, .smv__incidentsHeader, [class*="verticalSections"]');
    if (!summaryLoaded && !rows.length) return { home: null, away: null };

    const redCardSelector = [
      '.redCard-ico',
      '.yellowRedCard-ico',
      '[class*="redCard" i]',
      '[class*="red-card" i]',
      '[data-testid*="redCard" i]',
      '[data-testid*="red-card" i]',
      '[aria-label*="cartão vermelho" i]',
      '[aria-label*="red card" i]',
      '[title*="cartão vermelho" i]',
      '[title*="red card" i]',
      'img[alt*="cartão vermelho" i]',
      'img[alt*="red card" i]'
    ].join(',');
    const normalize = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const sidePattern = {
      home: /homeParticipant|incidentHome|homeEvent|(^|[\s_-])(home|casa|mandante)([\s_-]|$)/i,
      away: /awayParticipant|incidentAway|awayEvent|(^|[\s_-])(away|fora|visitante)([\s_-]|$)/i
    };
    const eventSide = row => {
      const text = normalize(row.textContent);
      const normalizedHome = normalize(homeName);
      const normalizedAway = normalize(awayName);
      if (normalizedHome && text.includes(normalizedHome)) return { side: 'home', priority: 4 };
      if (normalizedAway && text.includes(normalizedAway)) return { side: 'away', priority: 4 };
      let node = row;
      for (let depth = 0; node && depth < 5; depth += 1, node = node.parentElement) {
        const identity = `${clean(typeof node.className === 'string' ? node.className : node.getAttribute && node.getAttribute('class'))} ${clean(node.getAttribute && node.getAttribute('data-side'))} ${clean(node.getAttribute && node.getAttribute('data-testid'))}`;
        if (sidePattern.home.test(identity)) return { side: 'home', priority: depth === 0 ? 3 : 1 };
        if (sidePattern.away.test(identity)) return { side: 'away', priority: depth === 0 ? 3 : 1 };
      }
      return { side: '', priority: 0 };
    };
    const eventSignature = (row, index) => {
      const text = clean(row.textContent);
      const minute = text.match(/(?:^|\s)(\d{1,3})(?:\s*['’]|:\d{2})(?:\s|$)/);
      let player = firstText(row, [
        '[data-testid*="participantName" i]', '[class*="participantName" i]',
        'a[href*="/jogador/" i]', 'a[href*="/player/" i]'
      ]);
      if (!player && minute) {
        player = text.slice((minute.index || 0) + minute[0].length)
          .split(/\s*\(|\s+recebe\b|\s+gets\b|\s+received\b/i)[0].trim();
      }
      if (minute && player) return `${minute[1]}|${normalize(player)}`;
      const normalizedText = normalize(text);
      return normalizedText ? `text|${normalizedText}` : `anonymous|${index}`;
    };
    const events = new Map();
    rows.forEach((row, index) => {
      if (!row.querySelector(redCardSelector)) return;
      const resolved = eventSide(row);
      if (!resolved.side) return;
      const signature = eventSignature(row, index);
      const previous = events.get(signature);
      if (!previous || resolved.priority > previous.priority) events.set(signature, resolved);
    });
    let home = 0;
    let away = 0;
    events.forEach(event => { if (event.side === 'home') home += 1; else if (event.side === 'away') away += 1; });
    return { home, away };
  }

  function competitionName() {
    const breadcrumb = document.querySelector('nav[aria-label="Migalhas de pão"], nav[aria-label*="Migalhas" i], [class*="breadcrumb"]');
    if (!breadcrumb) return '';
    const links = [...breadcrumb.querySelectorAll('a')].map(link => clean(link.textContent)).filter(Boolean);
    return links.length ? links[links.length - 1] : '';
  }

  function lineupIdentity(element) {
    const parts = [];
    let node = element;
    for (let depth = 0; node && depth < 7; depth += 1, node = node.parentElement) {
      parts.push(clean(typeof node.className === 'string' ? node.className : node.getAttribute && node.getAttribute('class')));
      if (node.getAttribute) parts.push(clean(node.getAttribute('data-side')), clean(node.getAttribute('data-testid')), clean(node.getAttribute('aria-label')));
    }
    return parts.join(' ');
  }

  function lineupSide(element) {
    const identity = lineupIdentity(element);
    if (/(^|[\s_-])(home|casa|mandante)([\s_-]|$)/i.test(identity)) return 'home';
    if (/(^|[\s_-])(away|fora|visitante)([\s_-]|$)/i.test(identity)) return 'away';
    return '';
  }

  function lineupPosition(element) {
    const source = `${firstText(element, ['[class*="position" i]', '[data-testid*="position" i]'])} ${lineupIdentity(element)}`
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/goalkeeper|goleiro|(^|\W)gk(\W|$)|(^|\W)gol(\W|$)/.test(source)) return 'GK';
    if (/defender|defensor|zagueiro|lateral|(^|\W)df(\W|$)|(^|\W)def(\W|$)/.test(source)) return 'DF';
    if (/midfielder|meio|meia|volante|(^|\W)mf(\W|$)|(^|\W)mid(\W|$)/.test(source)) return 'MF';
    if (/forward|atacante|ataque|ponta|(^|\W)fw(\W|$)|(^|\W)fwd(\W|$)/.test(source)) return 'FW';
    return '';
  }

  function normalizedLabel(value) {
    return clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function formationValue(value) {
    const match = clean(value).match(/\b\d(?:\s*-\s*\d){1,4}\b/);
    return match ? match[0].replace(/\s/g, '') : '';
  }

  function formationPositions(formation, playerCount) {
    const lines = String(formation || '').split('-').map(Number).filter(Number.isFinite);
    const positions = ['GK'];
    if (lines.length >= 2) {
      positions.push(...Array(lines[0]).fill('DF'));
      const midfielders = lines.slice(1, -1).reduce((total, value) => total + value, 0);
      positions.push(...Array(midfielders).fill('MF'));
      positions.push(...Array(lines[lines.length - 1]).fill('FW'));
    }
    while (positions.length < playerCount) positions.push('');
    return positions.slice(0, playerCount);
  }

  function currentLineupPlayer(element) {
    if (!element || !element.querySelector) return null;
    const identity = element.querySelector('[data-testid="wcl-lineupsParticipantName"]') || element;
    const rawName = firstText(identity, [
      '[class*="wcl-name_" i]',
      '[class*="nameWrapper" i] [data-testid*="scores-simple-text" i]',
      '[class*="nameWrapper" i] > span',
      '[class*="nameWrapper" i] a',
      '[class*="participantName" i]',
      'a[href*="/jogador/" i]',
      'a[href*="/player/" i]'
    ]);
    const isGoalkeeper = /\((?:G|GK)\)/i.test(rawName);
    const name = rawName.replace(/(?:\s*\((?:G|GK|C)\))+\s*$/i, '').trim();
    const numberText = firstText(element, [
      '[class*="wcl-number_" i]',
      '[class*="participantNumber" i]',
      '[class*="number_" i]',
      '[class*="number" i]'
    ]);
    const numberMatch = numberText.match(/\d{1,3}/);
    if (!name || name.length < 2) return null;
    const link = element.querySelector('a[href*="/jogador/" i], a[href*="/player/" i]');
    const href = link && (link.getAttribute && link.getAttribute('href') || link.href);
    const externalId = extractEntityId(href, /\/(?:jogador|player)\/[^/?#]+\/([a-z0-9]+)\/?/i);
    const position = lineupPosition(element) || (isGoalkeeper ? 'GK' : '');
    return {
      number: numberMatch ? numberMatch[0] : '',
      name: name.slice(0, 80),
      position,
      ...(externalId ? { externalId } : {})
    };
  }

  function currentLineupData() {
    const legacyRoot = document.querySelector('.tabContent__lineups, [data-analytics-context="tab-lineups"], .lf__lineUp');
    const headerNodes = [...(document.querySelectorAll ? document.querySelectorAll('[data-testid="wcl-headerSection-text"], [class*="headerSection" i]') : [])];
    if (!legacyRoot && !headerNodes.length) return null;
    const root = legacyRoot || document;

    const result = {
      home: { formation: '', coach: '', starters: [], bench: [] },
      away: { formation: '', coach: '', starters: [], bench: [] }
    };
    const header = (root.querySelector && root.querySelector('.lf__formationHeader'))
      || document.querySelector('.lf__formationHeader, [class*="headerFormation" i], [data-testid="wcl-headerSection-custom"]');
    if (header) {
      const awayFormation = header.querySelector && header.querySelector('.lf__formationHeader--away');
      if (awayFormation) {
        result.away.formation = formationValue(awayFormation.textContent);
        const homeFormation = [...(header.querySelectorAll ? header.querySelectorAll('span') : [])].find(element => {
          const identity = clean(typeof element.className === 'string' ? element.className : element.getAttribute && element.getAttribute('class'));
          return !/lf__formationHeader--(?:away|label)/.test(identity) && formationValue(element.textContent);
        });
        result.home.formation = formationValue(homeFormation && homeFormation.textContent);
      } else {
        const matches = clean(header.textContent).match(/\b\d(?:\s*-\s*\d){1,4}\b/g) || [];
        if (matches[0]) result.home.formation = matches[0].replace(/\s/g, '');
        if (matches[1]) result.away.formation = matches[1].replace(/\s/g, '');
      }
    }

    const sections = [...(root.querySelectorAll ? root.querySelectorAll('.lf__lineUp .section, .lf__lineUp > .section, .section') : [])];
    const sectionLabel = section => normalizedLabel(firstText(section, [
      '[data-testid="wcl-headerSection-text"]',
      '[class*="headerSection" i]'
    ]));
    const sectionSides = box => {
      if (!box || !box.querySelectorAll) return [];
      return [...box.querySelectorAll('.lf__sides > .lf__side, .lf__side, [class*="wcl-sides_" i] > [class*="wcl-side_" i], [class*="wcl-side_" i]')].slice(0, 2);
    };
    const findSection = pattern => {
      const legacy = sections.find(section => pattern.test(sectionLabel(section)));
      if (legacy && sectionSides(legacy).length) return legacy;
      const headerNode = headerNodes.find(node => pattern.test(normalizedLabel(node.textContent)));
      if (!headerNode) return legacy || null;
      if (headerNode.nextElementSibling && sectionSides(headerNode.nextElementSibling).length) return headerNode.nextElementSibling;
      const parent = headerNode.parentElement;
      if (parent && sectionSides(parent).length) return parent;
      if (parent && parent.nextElementSibling && sectionSides(parent.nextElementSibling).length) return parent.nextElementSibling;
      return parent || legacy || null;
    };
    const subbedSection = findSection(/^(?:jogadores substituidos|substituted players)$/);
    const startersSection = findSection(/^(?:titulares|starting lineup|starters|onze inicial|alineacion titular)$/);
    const benchSection = findSection(/^(?:reservas|substitutos|substitutes|bench|suplentes|substituicoes)$/);
    const coachesSection = findSection(/^(?:tecnicos?|tecnicas?|treinadores?|coaches?|managers?|entrenadores?)$/);
    const participantSelector = '.lf__participantNew, [class*="participantNew" i], [data-testid^="wcl-lineupsParticipantGeneral"]';

    const readSides = (section, target) => {
      if (!section) return;
      const sides = sectionSides(section);
      ['home', 'away'].forEach((side, index) => {
        const sideRoot = sides[index];
        if (!sideRoot || !sideRoot.querySelectorAll) return;
        const seen = new Set();
        result[side][target] = [...sideRoot.querySelectorAll(participantSelector)]
          .map(currentLineupPlayer)
          .filter(player => {
            if (!player) return false;
            const key = player.externalId || normalizedLabel(player.name);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
      });
    };
    readSides(startersSection, 'starters');
    readSides(benchSection, 'bench');

    if (subbedSection) {
      const subbedSides = sectionSides(subbedSection);
      ['home', 'away'].forEach((side, index) => {
        if (result[side].starters.length >= 11) return;
        const subbedRoot = subbedSides[index];
        if (!subbedRoot || !subbedRoot.querySelectorAll) return;
        const needed = 11 - result[side].starters.length;
        const rawSubbed = [...subbedRoot.querySelectorAll(participantSelector)].map(currentLineupPlayer).filter(Boolean);
        if (!rawSubbed.length) return;
        const subbedStarters = rawSubbed.length >= needed * 2
          ? rawSubbed.filter((_, idx) => idx % 2 === 0).slice(0, needed)
          : rawSubbed.slice(0, needed);
        const extraBench = rawSubbed.length >= needed * 2
          ? rawSubbed.filter((_, idx) => idx % 2 === 1)
          : [];
        const combined = [...subbedStarters, ...result[side].starters];
        const gkIndex = combined.findIndex(player => player.position === 'GK');
        if (gkIndex > 0) {
          const [gk] = combined.splice(gkIndex, 1);
          combined.unshift(gk);
        }
        const seen = new Set();
        result[side].starters = combined.filter(player => {
          const key = player.externalId || normalizedLabel(player.name);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 11);
        extraBench.forEach(player => {
          const key = player.externalId || normalizedLabel(player.name);
          if (!seen.has(key) && !result[side].bench.some(item => (item.externalId || normalizedLabel(item.name)) === key)) {
            result[side].bench.push(player);
          }
        });
      });
    }

    if (coachesSection) {
      const sides = sectionSides(coachesSection);
      ['home', 'away'].forEach((side, index) => {
        const sideRoot = sides[index];
        if (!sideRoot) return;
        const candidate = (sideRoot.querySelectorAll && sideRoot.querySelectorAll(participantSelector)[0])
          || (sideRoot.querySelector && sideRoot.querySelector(participantSelector))
          || sideRoot;
        const coach = currentLineupPlayer(candidate);
        if (coach) {
          result[side].coach = coach.name.slice(0, 100);
          if (coach.externalId) result[side].coachExternalId = coach.externalId;
        }
      });
    }

    ['home', 'away'].forEach(side => {
      const positions = formationPositions(result[side].formation, result[side].starters.length);
      result[side].starters.forEach((player, index) => {
        if (!player.position) player.position = positions[index] || (index === 0 ? 'GK' : '');
      });
    });

    const total = result.home.starters.length + result.away.starters.length + result.home.bench.length + result.away.bench.length;
    return total ? result : null;
  }

  let lineupTabRequestedAt = 0;
  let summaryTabRequestedAt = 0;
  let cachedLineupsKey = '';
  let cachedLineups = null;

  function currentMatchKey() {
    const href = String(location && location.href || '');
    const midMatch = href.match(/[?&]mid=([^&#]+)/i);
    if (midMatch) return midMatch[1].toLowerCase();
    return href.split(/[?#]/)[0].replace(/\/resumo\/.*$/i, '').replace(/\/+$/, '').toLowerCase();
  }

  function readFreshLineupData() {
    const current = currentLineupData();
    if (current) return current;
    const result = {
      home: { formation: '', coach: '', starters: [], bench: [] },
      away: { formation: '', coach: '', starters: [], bench: [] }
    };
    const seen = { home: new Set(), away: new Set() };
    const candidates = [...document.querySelectorAll([
      '.lf__player', '.lf__participant', '[class*="participantNew" i]',
      '[class*="lineupPlayer" i]', '[class*="lineup__player" i]',
      '[data-testid*="lineup-player" i]', '[data-testid*="lineup_player" i]'
    ].join(','))];
    const unknown = [];
    candidates.forEach(element => {
      const name = firstText(element, [
        '.lf__playerName', '.lf__participantName', '[class*="playerName" i]',
        '[class*="participantName" i]', 'a[href*="/jogador/" i]', 'a[href*="/player/" i]'
      ]);
      if (!name || name.length < 2) return;
      const numberText = firstText(element, ['.lf__number', '[class*="playerNumber" i]', '[class*="participantNumber" i]', '[class*="number" i]']);
      const numberMatch = (numberText || clean(element.textContent)).match(/(?:^|\s)(\d{1,3})(?:\s|$)/);
      const player = { number: numberMatch ? numberMatch[1] : '', name: name.slice(0, 80), position: lineupPosition(element) };
      const side = lineupSide(element);
      const bench = /bench|substitut|reserve|reservas|banco/i.test(lineupIdentity(element));
      if (!side) return unknown.push({ player, bench });
      const key = player.name.toLowerCase();
      if (seen[side].has(key)) return;
      seen[side].add(key);
      result[side][bench ? 'bench' : 'starters'].push(player);
    });
    if (!result.home.starters.length && !result.away.starters.length && unknown.length >= 14) {
      unknown.forEach((item, index) => {
        const side = index % 2 === 0 ? 'home' : 'away';
        const key = item.player.name.toLowerCase();
        if (seen[side].has(key)) return;
        seen[side].add(key);
        result[side][item.bench ? 'bench' : 'starters'].push(item.player);
      });
    }
    ['home', 'away'].forEach(side => {
      if (result[side].starters.length > 11) result[side].bench.unshift(...result[side].starters.splice(11));
    });
    const formations = [...document.querySelectorAll('.lf__formation, [class*="formation" i], [data-testid*="formation" i]')];
    formations.forEach(element => {
      const match = clean(element.textContent).match(/\b\d(?:\s*-\s*\d){1,4}\b/);
      if (!match) return;
      const value = match[0].replace(/\s/g, '');
      const side = lineupSide(element);
      if (side && !result[side].formation) result[side].formation = value;
      else if (!result.home.formation) result.home.formation = value;
      else if (!result.away.formation) result.away.formation = value;
    });
    const coaches = [...document.querySelectorAll('.lf__coach, [class*="coach" i], [data-testid*="coach" i], [class*="treinador" i]')];
    coaches.forEach(element => {
      let name = firstText(element, ['[class*="name" i]', 'a']) || clean(element.textContent);
      name = name.replace(/^(?:treinador|técnico|tecnico|coach)\s*:?\s*/i, '').trim();
      const side = lineupSide(element);
      if (!name || name.length < 2) return;
      if (side && !result[side].coach) result[side].coach = name.slice(0, 100);
      else if (!result.home.coach) result.home.coach = name.slice(0, 100);
      else if (!result.away.coach) result.away.coach = name.slice(0, 100);
    });
    const total = result.home.starters.length + result.away.starters.length + result.home.bench.length + result.away.bench.length;
    return total ? result : null;
  }

  function lineupData() {
    const matchKey = currentMatchKey();
    if (matchKey && matchKey !== cachedLineupsKey) {
      cachedLineupsKey = matchKey;
      cachedLineups = null;
    }
    const fresh = readFreshLineupData();
    if (fresh) {
      cachedLineupsKey = matchKey;
      cachedLineups = fresh;
      return fresh;
    }
    return cachedLineups;
  }

  function returnToSummaryTab() {
    const onLineupsUrl = /\/resumo\/equipes/i.test(String(location && location.href || ''));
    const summaryMounted = Boolean(document.querySelector('.smv__verticalSections, .smv__incidentsHeader, [class*="verticalSections"]'));
    if ((!onLineupsUrl && summaryMounted) || Date.now() - summaryTabRequestedAt < 3000) return false;
    const summaryTab = [...document.querySelectorAll('a,button,[role="tab"]')].find(element => {
      const label = normalizedLabel(element.textContent);
      const href = clean(element.getAttribute && element.getAttribute('href'));
      const analytics = normalizedLabel(element.getAttribute && (element.getAttribute('data-analytics-alias') || element.getAttribute('data-testid')));
      return /^(?:resumo|resumo de jogo|sumario|summary|match|jogo)$/.test(label)
        || /\/resumo\/resumo-de-jogo(?:\/|$|[?#])/i.test(href)
        || /(?:match-summary|resumo-de-jogo)/.test(analytics);
    });
    if (!summaryTab) return false;
    summaryTabRequestedAt = Date.now();
    summaryTab.click();
    return true;
  }

  function hasCompleteLineup(data) {
    return Boolean(
      data && data.home && data.away
      && Array.isArray(data.home.starters) && data.home.starters.length >= 7
      && Array.isArray(data.away.starters) && data.away.starters.length >= 7
    );
  }

  function ensureLineupsLoaded() {
    if (hasCompleteLineup(lineupData())) {
      returnToSummaryTab();
      return false;
    }
    if (Date.now() - lineupTabRequestedAt < 5000) return false;
    const tab = [...document.querySelectorAll('a,button,[role="tab"]')].find(element => {
      const label = normalizedLabel(element.textContent);
      const href = clean(element.getAttribute && element.getAttribute('href'));
      const analytics = normalizedLabel(element.getAttribute && (element.getAttribute('data-analytics-alias') || element.getAttribute('data-testid')));
      return /^(?:formacoes?|escalacoes?|lineups?|teams?)$/.test(label)
        || /\/resumo\/equipes(?:\/|$|[?#])/i.test(href)
        || /(?:lineups?|formacoes?|equipes?)/.test(analytics);
    });
    if (!tab) return false;
    lineupTabRequestedAt = Date.now();
    tab.click();
    return true;
  }

  function penaltyShootoutData(duel) {
    let attemptsHome = 0;
    let attemptsAway = 0;
    const attemptDetected = [...document.querySelectorAll('.smv__incidentsHeader, [class*="incidentsHeader"]')].some(header => {
      if (!/p[êe]nalt|penalt/i.test(clean(header.textContent))) return false;
      let section = header.parentElement;
      let rows = [];
      for (let depth = 0; section && depth < 4; depth += 1, section = section.parentElement) {
        rows = section.querySelectorAll ? [...section.querySelectorAll('.smv__participantRow, [class*="participantRow"]')] : [];
        if (rows.length) break;
      }
      rows.forEach(row => {
        const identity = `${clean(row.className)} ${clean(row.getAttribute && row.getAttribute('data-side'))}`;
        if (/homeParticipant|incidentHome|homeEvent/i.test(identity)) attemptsHome += 1;
        else if (/awayParticipant|incidentAway|awayEvent/i.test(identity)) attemptsAway += 1;
      });
      return rows.length > 0;
    });
    const winnerDetected = Boolean(duel && duel.querySelector([
      '.participant__winner', '[class*="winner" i]', '[data-testid*="winner" i]',
      '[aria-label*="vencedor" i]', '[aria-label*="winner" i]', '[title*="vencedor" i]', '[title*="winner" i]'
    ].join(',')));
    const sources = [document.title, clean(duel && duel.textContent)];
    for (const source of sources) {
      const result = String(source || '').match(/(?:^|[\s([])(?:P[ÊE]N(?:ALTIS)?|PENALTIES)\s*[:.]?\s*(\d+)\s*[-–—:]\s*(\d+)/i);
      if (result) {
        const home = Number(result[1]);
        const away = Number(result[2]);
        const remainingHome = Math.max(0, 5 - attemptsHome);
        const remainingAway = Math.max(0, 5 - attemptsAway);
        const decidedEarly = attemptsHome + attemptsAway > 0 && (home > away + remainingAway || away > home + remainingHome);
        const decidedAfterEqualAttempts = attemptsHome >= 5 && attemptsHome === attemptsAway && home !== away;
        return { detected: true, home, away, active: home + away > 0 || attemptDetected, finished: winnerDetected || decidedEarly || decidedAfterEqualAttempts };
      }
    }
    return { detected: attemptDetected, home: attemptDetected ? 0 : null, away: attemptDetected ? 0 : null, active: attemptDetected, finished: winnerDetected };
  }

  function incidentRowSide(row) {
    let node = row;
    for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
      const identity = `${clean(typeof node.className === 'string' ? node.className : node.getAttribute && node.getAttribute('class'))} ${clean(node.getAttribute && node.getAttribute('data-side'))} ${clean(node.getAttribute && node.getAttribute('data-testid'))}`;
      if (/(^|[\s_-])(home|casa|mandante)([\s_-]|$)|homeParticipant|incidentHome|homeEvent/i.test(identity)) return 'home';
      if (/(^|[\s_-])(away|fora|visitante)([\s_-]|$)|awayParticipant|incidentAway|awayEvent/i.test(identity)) return 'away';
    }
    return '';
  }

  function goalIncidentsData() {
    const rows = [...document.querySelectorAll('.smv__participantRow, [class*="participantRow"]')];
    const goalSelector = '[data-testid="wcl-icon-soccer"], [data-testid*="goal" i], [data-testid*="soccer" i], .soccer-ball, .soccer-ball-own, svg[class*="soccer" i], [class*="goal" i]';
    const invalidSelector = '[data-testid*="missed" i], [data-testid*="var" i], .penalty-missed, [class*="missed" i], [data-testid="wcl-icon-incidents-substitution"], .substitution-ico';
    const goals = [];
    const seen = new Set();
    rows.forEach((row, index) => {
      if (!row || !row.querySelector || !row.querySelector(goalSelector)) return;
      if (row.querySelector(invalidSelector)) return;
      const rawText = clean(row.textContent);
      if (/p[êe]nalti perdido|missed penalty|gol anulado|no goal|impedimento/i.test(rawText)) return;
      const side = incidentRowSide(row);
      if (!side) return;
      const minuteText = firstText(row, ['.smv__timeBox', '[class*="timeBox" i]', '[class*="incidentTime" i]'])
        || ((rawText.match(/(?:^|\s)(\d{1,3}(?:\+\d{1,2})?\s*['’′])/) || [])[1] || '');
      const minute = clean(minuteText);
      if (!/\d/.test(minute)) return;
      const links = row.querySelectorAll
        ? [...row.querySelectorAll('a.smv__playerName, .smv__playerName, a[href*="/jogador/" i], a[href*="/player/" i], [data-testid*="participantName" i]')]
        : [];
      const scorerNode = links[0] || null;
      const rawPlayerName = scorerNode ? clean(scorerNode.textContent) : '';
      const playerName = rawPlayerName.replace(/^\(|\)$/g, '').replace(/(?:\s*\((?:G|GK|C|P|GC|OG)\))+\s*$/i, '').trim();
      const scorerHref = scorerNode
        ? (clean(scorerNode.getAttribute && scorerNode.getAttribute('href')) || clean(scorerNode.href))
        : '';
      const playerExternalId = extractEntityId(scorerHref, /\/(?:jogador|player)\/[^/?#]+\/([a-z0-9]+)\/?/i);
      const scoreText = firstText(row, ['.smv__incidentHomeScore', '.smv__incidentAwayScore', '.smv__incidentScore', '[class*="incidentScore" i]'])
        || ((rawText.match(/\b(\d+\s*-\s*\d+)\b/) || [])[1] || '');
      const key = `${side}|${minute}|${scoreText || index}`;
      if (seen.has(key)) return;
      seen.add(key);
      goals.push({
        key,
        side,
        minute,
        playerName: playerName.slice(0, 80),
        playerExternalId,
        scoreText
      });
    });
    return goals;
  }

  function substitutionIncidentsData() {
    const rows = [...document.querySelectorAll('.smv__participantRow, [class*="participantRow"]')];
    const subSelector = '[data-testid="wcl-icon-incidents-substitution"], [data-testid*="substitution" i], .substitution-ico, [class*="substitution" i], .smv__subDown, [class*="subDown" i]';
    const substitutions = [];
    const seen = new Set();
    rows.forEach(row => {
      if (!row || !row.querySelector || !row.querySelector(subSelector)) return;
      const side = incidentRowSide(row);
      if (!side) return;
      const rawText = clean(row.textContent);
      const minuteText = firstText(row, ['.smv__timeBox', '[class*="timeBox" i]', '[class*="incidentTime" i]'])
        || ((rawText.match(/(?:^|\s)(\d{1,3}(?:\+\d{1,2})?\s*['’′])/) || [])[1] || '');
      const minute = clean(minuteText);
      const outNode = row.querySelector('.smv__subDown a[href*="/jogador/" i], .smv__subDown a[href*="/player/" i], a.smv__subDown, .smv__subDown, [class*="subDown" i]');
      const allParticipants = row.querySelectorAll
        ? [...row.querySelectorAll('a.smv__playerName, .smv__playerName, a[href*="/jogador/" i], a[href*="/player/" i]')]
        : [];
      const inNode = allParticipants.find(node => {
        if (!node || node === outNode) return false;
        if (outNode && outNode.contains && outNode.contains(node)) return false;
        const cls = clean(typeof node.className === 'string' ? node.className : node.getAttribute && node.getAttribute('class'));
        return !/subDown/i.test(cls);
      }) || null;
      if (!inNode || !outNode) return;
      const inName = clean(inNode.textContent).replace(/^\(|\)$/g, '').replace(/(?:\s*\((?:G|GK|C)\))+\s*$/i, '').trim().slice(0, 80);
      const outName = clean(outNode.textContent).replace(/^\(|\)$/g, '').replace(/(?:\s*\((?:G|GK|C)\))+\s*$/i, '').trim().slice(0, 80);
      if (!inName || !outName) return;
      const inHref = clean(inNode.getAttribute && inNode.getAttribute('href')) || clean(inNode.href);
      const outHref = clean(outNode.getAttribute && outNode.getAttribute('href')) || clean(outNode.href);
      const inExternalId = extractEntityId(inHref, /\/(?:jogador|player)\/[^/?#]+\/([a-z0-9]+)\/?/i);
      const outExternalId = extractEntityId(outHref, /\/(?:jogador|player)\/[^/?#]+\/([a-z0-9]+)\/?/i);
      const key = `${side}|${minute}|${outExternalId || normalizedLabel(outName)}|${inExternalId || normalizedLabel(inName)}`;
      if (seen.has(key)) return;
      seen.add(key);
      substitutions.push({
        key,
        side,
        minute,
        inName,
        inExternalId,
        outName,
        outExternalId
      });
    });
    return substitutions;
  }

  function cardIncidentsData() {
    const rows = [...document.querySelectorAll('.smv__participantRow, [class*="participantRow"]')];
    const cardSelector = [
      '.yellowCard-ico', '.redCard-ico', '.yellowRedCard-ico',
      '[class*="yellowCard" i]', '[class*="yellow-card" i]', '[data-testid*="yellowCard" i]', '[data-testid*="yellow-card" i]',
      '[class*="redCard" i]', '[class*="red-card" i]', '[data-testid*="redCard" i]', '[data-testid*="red-card" i]',
      '[class*="yellowRed" i]', '[class*="yellow-red" i]', '[data-testid*="yellowRed" i]', '[data-testid*="yellow-red" i]',
      '[aria-label*="cartão" i]', '[aria-label*="card" i]', '[title*="cartão" i]', '[title*="card" i]'
    ].join(',');

    const cards = [];
    const seen = new Set();
    rows.forEach((row, index) => {
      if (!row || !row.querySelector) return;
      const cardNode = row.querySelector(cardSelector);
      if (!cardNode) return;
      if (row.querySelector('.smv__subDown, [class*="subDown" i], [data-testid="wcl-icon-incidents-substitution"], .substitution-ico')) return;

      const cardIdentity = `${clean(typeof cardNode.className === 'string' ? cardNode.className : cardNode.getAttribute && cardNode.getAttribute('class'))} ${clean(cardNode.getAttribute && cardNode.getAttribute('data-testid'))} ${clean(cardNode.getAttribute && cardNode.getAttribute('aria-label'))} ${clean(cardNode.getAttribute && cardNode.getAttribute('title'))}`;

      let cardType = '';
      if (/yellowRed|yellow-red|segundo\s+cart[aã]o|second\s+yellow/i.test(cardIdentity)) {
        cardType = 'secondYellow';
      } else if (/redCard|red-card|cart[aã]o\s+vermelho|\bred\s+card\b/i.test(cardIdentity)) {
        cardType = 'red';
      } else if (/yellowCard|yellow-card|cart[aã]o\s+amarelo|\byellow\s+card\b|yellow/i.test(cardIdentity)) {
        cardType = 'yellow';
      }

      if (!cardType) {
        if (row.querySelector('.yellowRedCard-ico, [class*="yellowRed" i], [class*="yellow-red" i]')) cardType = 'secondYellow';
        else if (row.querySelector('.redCard-ico, [class*="redCard" i], [class*="red-card" i]')) cardType = 'red';
        else if (row.querySelector('.yellowCard-ico, [class*="yellowCard" i], [class*="yellow-card" i]')) cardType = 'yellow';
      }
      if (!cardType) return;

      const side = incidentRowSide(row);
      if (!side) return;

      const rawText = clean(row.textContent);
      const minuteText = firstText(row, ['.smv__timeBox', '[class*="timeBox" i]', '[class*="incidentTime" i]'])
        || ((rawText.match(/(?:^|\s)(\d{1,3}(?:\+\d{1,2})?\s*['’′])/) || [])[1] || '');
      const minute = clean(minuteText);

      const links = row.querySelectorAll
        ? [...row.querySelectorAll('a.smv__playerName, .smv__playerName, a[href*="/jogador/" i], a[href*="/player/" i], [data-testid*="participantName" i]')]
        : [];
      const playerNode = links[0] || null;
      const rawPlayerName = playerNode ? clean(playerNode.textContent) : '';
      const playerName = rawPlayerName.replace(/^\(|\)$/g, '').replace(/(?:\s*\((?:G|GK|C)\))+\s*$/i, '').trim();
      const playerHref = playerNode
        ? (clean(playerNode.getAttribute && playerNode.getAttribute('href')) || clean(playerNode.href))
        : '';
      const playerExternalId = extractEntityId(playerHref, /\/(?:jogador|player)\/[^/?#]+\/([a-z0-9]+)\/?/i);

      const key = `${side}|${minute}|${cardType}|${playerExternalId || normalizedLabel(playerName) || index}`;
      if (seen.has(key)) return;
      seen.add(key);

      cards.push({
        key,
        side,
        minute,
        cardType,
        type: cardType,
        playerName: playerName.slice(0, 80),
        playerExternalId
      });
    });
    return cards;
  }

  const parseStatNumber = value => {
    if (value === null || value === undefined) return 0;
    const cleanNum = String(value).replace(/%/g, '').replace(/,/g, '.').trim();
    const num = Math.round(Number(cleanNum));
    return Number.isFinite(num) ? Math.max(0, num) : 0;
  };

  const normalizeStatCategory = label => {
    const norm = normalizedLabel(label);
    if (!norm) return null;
    if (norm.includes('posse') || norm.includes('possession')) return 'possession';
    if (norm.includes('total de finaliz') || norm.includes('goal attempt') || norm.includes('total shot') || norm === 'finalizacoes') return 'shots';
    if ((norm.includes('finalizac') && (norm.includes('alvo') || norm.includes('certa'))) || (norm.includes('shot') && (norm.includes('goal') || norm.includes('target')))) return 'shotsOnTarget';
    if (norm.includes('escanteio') || norm.includes('corner')) return 'corners';
    if (norm.includes('falta') || norm.includes('foul')) return 'fouls';
    if (norm.includes('impedimento') || norm.includes('offside')) return 'offsides';
    if ((norm.includes('cart') && norm.includes('amarel')) || norm.includes('yellow card')) return 'yellowCards';
    if (norm.includes('defesa') || norm.includes('save')) return 'saves';
    return null;
  };

  let cachedStatistics = null;

  function matchStatisticsData() {
    const stats = {};
    const elements = [
      ...(document.querySelectorAll ? document.querySelectorAll('[data-testid="wcl-statistics"], .wcl-statistics_vZTGP, .stat__row') : [])
    ];

    elements.forEach(element => {
      const labelRow = element.querySelector ? element.querySelector('[class*="labelRow"]') : null;
      let homeText = '';
      let categoryText = '';
      let awayText = '';

      if (labelRow && labelRow.children && labelRow.children.length >= 3) {
        homeText = clean(labelRow.children[0].textContent);
        categoryText = clean(labelRow.children[1].textContent);
        awayText = clean(labelRow.children[2].textContent);
      } else {
        const homeEl = element.querySelector ? element.querySelector('.stat__homeValue, [class*="homeValue"], [class*="value_"]:first-child') : null;
        const catEl = element.querySelector ? element.querySelector('.stat__categoryName, [data-testid="wcl-simple-text-01"], [class*="category"]') : null;
        const awayEl = element.querySelector ? element.querySelector('.stat__awayValue, [class*="awayValue"] [class*="value_"], [class*="value_"]:last-child') : null;
        homeText = homeEl ? clean(homeEl.textContent) : '';
        categoryText = catEl ? clean(catEl.textContent) : '';
        awayText = awayEl ? clean(awayEl.textContent) : '';
      }

      const key = normalizeStatCategory(categoryText);
      if (!key) return;
      if (stats[key]) return;

      stats[key] = {
        home: parseStatNumber(homeText),
        away: parseStatNumber(awayText)
      };
    });

    if (Object.keys(stats).length > 0) {
      cachedStatistics = { ...(cachedStatistics || {}), ...stats };
      return cachedStatistics;
    }
    return cachedStatistics;
  }

  function payload() {
    const lineups = lineupData();
    if (document.hidden || lineups) ensureLineupsLoaded();
    const stats = matchStatisticsData();
    const duel = document.querySelector('.duelParticipant');
    if (!duel) return null;
    const home = teamData(duel, 'home');
    const away = teamData(duel, 'away');
    if (!home.name && !away.name) return null;

    const score = scoreData(duel);
    const aggregate = aggregateData(duel);
    const redCards = redCardData(home.name, away.name);
    const penaltyShootout = penaltyShootoutData(duel);
    const goals = goalIncidentsData();
    const substitutions = substitutionIncidentsData();
    const cards = cardIncidentsData();
    const periodLabel = firstText(duel, [
      '.duelParticipant__score .fixedHeaderDuel__detailStatus',
      '.duelParticipant__score .detailScore__status',
      '.duelParticipant__score .duelParticipant__startTime',
      '.duelParticipant__startTime',
      '.duelParticipant__status'
    ]);
    const rawClock = firstText(duel, [
      '.duelParticipant__score .eventAndAddedTime .eventTime',
      '.duelParticipant__score .eventTime'
    ]);
    const addedText = firstText(duel, ['.duelParticipant__score .addedTime']);
    const addedSeconds = (addedText.match(/\+\s*\d{1,2}:[0-5]\d\s*['’′]?/) || [''])[0].replace(/\s+/g, '');
    const clock = rawClock && addedSeconds && !rawClock.includes('+') ? `${rawClock}${addedSeconds}` : (rawClock || addedSeconds);
    const addedMatch = (addedText || rawClock || '').match(/\+(\d+)/);
    const clockPrecision = /:\d{2}/.test(clock) ? 'seconds' : (clock ? 'minutes' : '');

    const pageTitle = document.title || '';
    const titleAbbrMatch = pageTitle.match(/^([A-Z0-9]{2,5})\s+(?:\d+\s*[-–—:]\s*\d+|[-–—])\s+([A-Z0-9]{2,5})\b/i);
    const homeAbbr = titleAbbrMatch ? titleAbbrMatch[1].toUpperCase() : '';
    const awayAbbr = titleAbbrMatch ? titleAbbrMatch[2].toUpperCase() : '';

    return {
      source: 'flashscore-extension',
      url: location.href,
      title: pageTitle,
      homeName: home.name,
      awayName: away.name,
      homeAbbr,
      awayAbbr,
      homeCrest: home.crest,
      awayCrest: away.crest,
      homeExternalId: home.externalId,
      awayExternalId: away.externalId,
      scoreHome: score.home,
      scoreAway: score.away,
      aggregateHomeBase: aggregate.home,
      aggregateAwayBase: aggregate.away,
      aggregateSourceText: aggregate.source,
      redCardsHome: redCards.home,
      redCardsAway: redCards.away,
      penaltyShootoutDetected: penaltyShootout.detected,
      penaltyShootoutActive: penaltyShootout.active,
      penaltyShootoutFinished: penaltyShootout.finished,
      penaltyScoreHome: penaltyShootout.home,
      penaltyScoreAway: penaltyShootout.away,
      lineups,
      stats,
      goals,
      substitutions,
      cards,
      competition: competitionName(),
      period: periodLabel,
      periodLabel,
      status: periodLabel || document.title,
      clock,
      clockPrecision,
      additionalTime: addedMatch ? Number(addedMatch[1]) : 0,
      readAt: Date.now()
    };
  }

  function send(force = false) {
    scheduled = 0;
    const value = payload();
    if (!value) return;
    const stable = { ...value, readAt: 0 };
    const token = JSON.stringify(stable);
    const now = Date.now();
    if (!force && token === lastToken && now - lastSentAt < 5000) return;
    lastToken = token;
    lastSentAt = now;
    chrome.runtime.sendMessage({ type: 'placar-studio-flashscore', payload: value }, () => void chrome.runtime.lastError);
  }

  function schedule() {
    if (scheduled) return;
    scheduled = setTimeout(() => send(false), 180);
  }

  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'class'] });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) send(true);
  });
  window.addEventListener('pageshow', () => send(true));
  send(true);
  setTimeout(() => { if (document.hidden) ensureLineupsLoaded(); }, 2500);
  setInterval(() => send(true), 5000);
})();

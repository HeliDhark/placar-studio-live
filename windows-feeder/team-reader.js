(() => {
  'use strict';

  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const normalized = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const absoluteUrl = value => {
    try { return new URL(String(value || ''), location.href).href; } catch { return ''; }
  };
  const first = (root, selectors) => {
    for (const selector of selectors) {
      const element = root && root.querySelector(selector);
      if (element) return element;
    }
    return null;
  };
  const firstText = (root, selectors) => clean(first(root, selectors)?.textContent);
  const visible = element => {
    if (!element) return false;
    try {
      if (typeof getComputedStyle === 'function') {
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
      }
    } catch {}
    try {
      if (typeof element.getClientRects === 'function') return element.getClientRects().length > 0;
    } catch {}
    return element.offsetParent !== null || typeof element.offsetParent === 'undefined';
  };
  const externalId = value => {
    try {
      const parts = new URL(value, location.href).pathname.split('/').filter(Boolean);
      const marker = parts.findIndex(part => /^(?:jogador|player|equipe|team)$/i.test(part));
      return marker >= 0 && parts[marker + 2] ? clean(parts[marker + 2]) : '';
    } catch { return ''; }
  };
  const positionFromLabel = value => {
    const label = normalized(value);
    if (/goleir|goalkeeper|keepers?|(^|\W)gk(\W|$)/.test(label)) return 'GK';
    if (/defensor|defensores|zagueir|lateral|defender|(^|\W)df(\W|$)/.test(label)) return 'DF';
    if (/meio.?camp|meias?|volante|midfielder|(^|\W)mf(\W|$)/.test(label)) return 'MF';
    if (/atacante|ataque|ponta|forward|(^|\W)fw(\W|$)/.test(label)) return 'FW';
    if (/tecnic|treinador|coach|manager|entrenador/.test(label)) return 'COACH';
    return '';
  };
  const numberFor = (row, name) => {
    const explicit = firstText(row, [
      '.lineupTable__cell--jersey', '[class*="jersey" i]', '[class*="shirtNumber" i]',
      '[class*="playerNumber" i]', '[class*="participantNumber" i]', '[data-testid*="number" i]'
    ]);
    const explicitMatch = explicit.match(/^#?\s*(\d{1,3})\b/);
    if (explicitMatch) return explicitMatch[1];
    const text = clean(row?.innerText || row?.textContent).replace(clean(name), ' ').trim();
    const leading = text.match(/^#?\s*(\d{1,3})\b/);
    return leading ? leading[1] : '';
  };
  const photoFor = (row, name) => {
    const images = [...(row?.querySelectorAll?.('img') || [])];
    const matching = images.find(image => normalized(image.alt) === normalized(name))
      || images.find(image => /(?:player|participant|person|avatar)/i.test(`${image.className || ''} ${image.getAttribute?.('data-testid') || ''}`));
    return matching ? absoluteUrl(matching.currentSrc || matching.src) : '';
  };
  const teamName = () => {
    const direct = firstText(document, [
      '[data-testid*="team-name" i]', '[data-testid*="participant-name" i]', '.heading__name',
      '[class*="teamHeader" i] h1', 'main h1'
    ]);
    if (direct) return direct;
    return clean(document.title).replace(/^Futebol:\s*/i, '').replace(/\s*[-–|].*$/, '');
  };
  const teamCrest = name => {
    const images = [...document.querySelectorAll('img')];
    const exact = images.find(image => normalized(image.alt) === normalized(name));
    const image = exact || first(document, ['.heading__logo', 'img[class*="logo" i]']);
    return image ? absoluteUrl(image.currentSrc || image.src) : '';
  };
  const teamCountry = () => {
    const links = [...document.querySelectorAll('main .breadcrumb a, main h2.breadcrumb a')]
      .map(link => clean(link.textContent)).filter(value => value && !/^futebol$/i.test(value));
    if (links.length) return links[links.length - 1];
    const flag = first(document, ['main .breadcrumb [title]', 'main [class*="country" i]', 'main [data-testid*="country" i]']);
    return clean(flag?.textContent || flag?.getAttribute?.('title') || flag?.getAttribute?.('alt'));
  };
  const totalControls = () => {
    const buttons = [...document.querySelectorAll('button#overall-all, button[role="tab"]')]
      .filter(button => button.id === 'overall-all' || normalized(button.textContent) === 'total');
    const button = buttons.find(visible) || buttons[buttons.length - 1] || null;
    const selected = Boolean(button && (
      button.classList?.contains('filter__filter--selected')
      || button.getAttribute?.('aria-selected') === 'true'
    ));
    const tables = [...document.querySelectorAll('#overall-all-table, .squad-table.profileTable')]
      .filter(table => table.id === 'overall-all-table');
    const table = tables.find(visible) || (selected ? tables[tables.length - 1] : null) || null;
    return { button, selected, table };
  };
  const readTotalTable = table => {
    const players = new Map();
    const coaches = new Map();
    const sections = [...table.querySelectorAll('.lineupTable, [class*="lineupTable" i]')]
      .filter(section => first(section, ['.lineupTable__title', '[class*="lineupTable__title" i]', '[class*="sectionHeader" i]']));
    for (const section of sections) {
      const position = positionFromLabel(firstText(section, [
        '.lineupTable__title', '[class*="lineupTable__title" i]', '[class*="sectionHeader" i]', '[data-testid*="header" i]'
      ]));
      if (!position) continue;
      const rows = [...section.querySelectorAll('.lineupTable__row, [class*="lineupTable__row" i], tr')];
      for (const row of rows) {
        const anchor = first(row, ['a[href*="/jogador/" i]', 'a[href*="/player/" i]']);
        if (!anchor) continue;
        const name = clean(anchor.textContent || anchor.getAttribute('title') || anchor.getAttribute('aria-label'));
        const sourceUrl = absoluteUrl(anchor.href || anchor.getAttribute('href'));
        const id = externalId(sourceUrl);
        if (!id || !name || name.length < 2) continue;
        const value = {
          externalId: id, sourceUrl, name: name.slice(0, 100),
          number: position === 'COACH' ? '' : numberFor(row, name),
          position: position === 'COACH' ? '' : position,
          photo: photoFor(row, name)
        };
        const destination = position === 'COACH' ? coaches : players;
        if (!destination.has(id)) destination.set(id, value);
      }
    }
    return { players: [...players.values()], coach: [...coaches.values()][0] || null, sections: sections.length };
  };

  let totalClickAt = 0;
  window.PlacarStudioTeamReader = async () => {
    const name = teamName();
    const pageExternalId = externalId(location.href);
    const controls = totalControls();
    if (controls.button && !controls.selected) {
      if (!totalClickAt || Date.now() - totalClickAt > 1200) {
        totalClickAt = Date.now();
        controls.button.click();
      }
      return {
        ready: false,
        message: 'Selecionando a aba Total do elenco',
        diagnostics: { name, externalId: pageExternalId, totalButton: true, totalSelected: false }
      };
    }
    if (!controls.table) {
      return {
        ready: false,
        message: controls.button ? 'Aguardando o elenco completo da aba Total' : 'Aguardando os filtros de elenco do Flashscore',
        diagnostics: { name, externalId: pageExternalId, totalButton: Boolean(controls.button), totalSelected: controls.selected }
      };
    }
    const result = readTotalTable(controls.table);
    if (!name || !pageExternalId || !result.players.length) {
      return {
        ready: false,
        message: result.sections ? 'Aguardando os jogadores da aba Total' : 'Aguardando as posições do elenco completo',
        diagnostics: {
          name, externalId: pageExternalId, totalButton: Boolean(controls.button), totalSelected: controls.selected,
          totalTable: true, sections: result.sections, players: result.players.length
        }
      };
    }
    return {
      ready: true,
      sourceProvider: 'flashscore',
      sourceUrl: location.href,
      externalId: pageExternalId,
      importedFilter: 'total',
      name: name.slice(0, 120),
      country: teamCountry().slice(0, 100),
      crest: teamCrest(name),
      players: result.players,
      coach: result.coach,
      diagnostics: { totalSelected: true, sections: result.sections, players: result.players.length }
    };
  };
})();

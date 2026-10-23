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

  const externalIdFromUrl = value => {
    try {
      const parts = new URL(value, location.href).pathname.split('/').filter(Boolean);
      const marker = parts.findIndex(part => /^(?:jogador|player|equipe|team)$/i.test(part));
      return marker >= 0 && parts[marker + 2] ? clean(parts[marker + 2]) : (parts[parts.length - 1] || '');
    } catch { return ''; }
  };

  const competitionName = () => {
    const direct = firstText(document, [
      '.heading__name', '.heading__title', '[class*="tournamentHeader" i] h1',
      '[class*="heading" i] h1', 'main h1'
    ]);
    if (direct) return direct;
    return clean(document.title).replace(/^Tabela\s+/i, '').replace(/\s*[-–|].*$/, '');
  };

  const competitionLogo = name => {
    const images = [...document.querySelectorAll('img')];
    const exact = images.find(image => normalized(image.alt) === normalized(name));
    const image = exact || first(document, ['.heading__logo', 'img[class*="logo" i]']);
    return image ? absoluteUrl(image.currentSrc || image.src) : '';
  };

  const competitionCountry = () => {
    const direct = firstText(document, [
      '.tournamentHeader__country', '[class*="tournamentHeader__country" i]',
      '[class*="countryName" i]'
    ]);
    if (direct) return direct;
    const breadcrumbLinks = [...document.querySelectorAll('main .breadcrumb a, .breadcrumb a')]
      .map(link => clean(link.textContent))
      .filter(value => value && !/^futebol$/i.test(value));
    if (breadcrumbLinks.length >= 2) return breadcrumbLinks[0]; // ex: Futebol > Brasil > Brasileirão -> Brasil
    if (breadcrumbLinks.length === 1) return breadcrumbLinks[0];
    try {
      const pathParts = new URL(location.href).pathname.split('/').filter(Boolean);
      if (pathParts[0] === 'futebol' && pathParts[1]) {
        return pathParts[1].charAt(0).toUpperCase() + pathParts[1].slice(1).replace(/-/g, ' ');
      }
    } catch {}
    return '';
  };

  const parseRow = row => {
    const rankEl = first(row, ['.tableCellRank', '[class*="cell--rank" i]', '[class*="tableCellRank" i]']);
    const rankText = clean(rankEl?.textContent || rankEl?.innerText || '');
    const rankMatch = rankText.match(/\d+/);
    const position = rankMatch ? Number(rankMatch[0]) : 0;
    const zone = clean(rankEl?.getAttribute?.('title') || rankEl?.title || '');

    const participantEl = first(row, ['.tableCellParticipant', '[class*="cell--participant" i]', '[class*="participant" i]']) || row;
    const linkEl = first(participantEl, ['a[href*="/equipe/"]', 'a[href*="/team/"]', 'a']);
    const nameEl = first(participantEl, ['.tableCellParticipant__name', '[class*="participantName" i]', 'a']) || linkEl;
    const teamName = clean(nameEl?.textContent || nameEl?.innerText || '');
    const teamHref = linkEl?.getAttribute?.('href') || linkEl?.href || '';
    const externalId = externalIdFromUrl(teamHref);

    const imgEl = first(participantEl, ['img.tableCellParticipant__image', 'img[class*="participant" i]', 'img']);
    const crest = imgEl ? absoluteUrl(imgEl.currentSrc || imgEl.src) : '';

    // Colunas numéricas: J, V, E, D, Gols (GP:GC), SG, PTS
    const valueCells = [...row.querySelectorAll('.table__cell--value, .tableCell--value, div.table__cell')]
      .map(cell => clean(cell.textContent || cell.innerText || ''));

    let j = 0, w = 0, d = 0, l = 0, gf = 0, ga = 0, sg = 0, pts = 0;

    const ptsEl = first(row, ['.table__cell--points', '.tableCellPoints', '[class*="cell--points" i]']);
    if (ptsEl) pts = Number(clean(ptsEl.textContent || ptsEl.innerText || '')) || 0;

    if (valueCells.length >= 5) {
      j = Number(valueCells[0]) || 0;
      w = Number(valueCells[1]) || 0;
      d = Number(valueCells[2]) || 0;
      l = Number(valueCells[3]) || 0;
      const goalsText = valueCells[4] || '';
      const goalsMatch = goalsText.match(/(\d+)\s*[:\-]\s*(\d+)/);
      if (goalsMatch) {
        gf = Number(goalsMatch[1]) || 0;
        ga = Number(goalsMatch[2]) || 0;
        sg = gf - ga;
      }
      if (valueCells[5] && !ptsEl) {
        // Se SG veio explícito
        const sgVal = Number(valueCells[5]);
        if (!isNaN(sgVal)) sg = sgVal;
      }
      if (!ptsEl && valueCells.length >= 7) {
        pts = Number(valueCells[6]) || 0;
      }
    }

    return {
      position,
      name: teamName,
      externalId,
      link: teamHref,
      crest,
      j,
      w,
      d,
      l,
      gf,
      ga,
      sg,
      pts,
      zone
    };
  };

  const readStandingsTables = () => {
    const tableWrappers = [...document.querySelectorAll('.ui-table, .tableWrapper, #tournament-table')];
    const tables = { main: [] };
    const groups = [];

    if (!tableWrappers.length) {
      // Tenta ler linhas soltas
      const rows = [...document.querySelectorAll('.ui-table__row, .table__row')]
        .filter(r => !r.className?.includes('header') && !r.className?.includes('heading'));
      tables.main = rows.map(parseRow).filter(item => item.name);
      return { hasGroups: false, groups, tables };
    }

    if (tableWrappers.length === 1) {
      const container = tableWrappers[0];
      const rows = [...container.querySelectorAll('.ui-table__row, .table__row')]
        .filter(r => !r.className?.includes('header') && !r.className?.includes('heading'));
      tables.main = rows.map(parseRow).filter(item => item.name);
      return { hasGroups: false, groups, tables };
    }

    // Múltiplos grupos / tabelas
    tableWrappers.forEach((wrapper, index) => {
      const groupId = `grupo_${index + 1}`;
      const headerText = firstText(wrapper, ['.table__header', '.subFilter__item', 'h3', 'h4']) || `Grupo ${String.fromCharCode(65 + index)}`;
      groups.push({ id: groupId, name: headerText });
      const rows = [...wrapper.querySelectorAll('.ui-table__row, .table__row')]
        .filter(r => !r.className?.includes('header') && !r.className?.includes('heading'));
      tables[groupId] = rows.map(parseRow).filter(item => item.name);
    });

    return {
      hasGroups: groups.length > 0,
      groups,
      tables
    };
  };

  window.PlacarStudioCompetitionReader = () => {
    const name = competitionName();
    const country = competitionCountry();
    const logo = competitionLogo(name);
    const { hasGroups, groups, tables } = readStandingsTables();

    return {
      name,
      country,
      logo,
      sourceUrl: location.href,
      hasGroups,
      groups,
      tables,
      readAt: Date.now()
    };
  };
})();

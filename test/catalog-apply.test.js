'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function loadModule() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return window.PlacarCatalogApply;
}

const apply = loadModule();

function fixture() {
  const players = Array.from({ length: 14 }, (_, index) => ({
    id: `p${index}`, name: `Jogador ${index}`, number: String(index + 1), position: index === 0 ? 'GK' : index < 5 ? 'DF' : index < 9 ? 'MF' : 'FW',
    memberships: [{ teamId: 'flamengo', number: '', position: '', photo: '' }]
  }));
  const catalog = {
    teams: [
      { id: 'flamengo', name: 'Flamengo', abbr: 'FLA', primary: '#c8102e', secondary: '#111111', textColor: '#ffffff', crest: '/fla.png',
        formation: '4-3-3', playerIds: [], defaultStarterIds: ['p13', 'p12'], coachIds: ['c1'] },
      { id: 'bahia-fla', name: 'Bahia Flamengo', abbr: 'BAF', crest: '/baf.png', playerIds: [], defaultStarterIds: [], coachIds: [] },
      { id: 'nacional-uy', name: 'Nacional', abbr: 'NAC', crest: '/nac.png', playerIds: [], defaultStarterIds: [], coachIds: [] },
      { id: 'nacional-pt', name: 'Nacional', abbr: 'NAC', crest: '/nac2.png', playerIds: [], defaultStarterIds: [], coachIds: [] },
      { id: 'sao-paulo', name: 'São Paulo', abbr: 'SAO', crest: '/sp.png', playerIds: [], defaultStarterIds: [], coachIds: [] }
    ],
    players,
    coaches: [{ id: 'c1', name: 'Técnico', teamIds: ['flamengo'] }]
  };
  const game = {
    teams: { home: { name: 'TIME DA CASA', source: 'sofascore' }, away: { name: 'TIME VISITANTE', source: 'sofascore' } },
    match: { competition: 'CAMPEONATO', competitionSource: 'manual' },
    lineups: { sourceMode: 'sofascore', sync: true, home: {}, away: {} },
    sofascore: { sync: { teams: true, crests: true, abbreviations: false, homeTeam: true, awayTeam: true, competition: false } }
  };
  return { catalog, game };
}

test('aplicar time na casa desliga só a identidade da casa', () => {
  const { catalog, game } = fixture();
  apply.applyTeamToGame(catalog, catalog.teams[0], 'home', game);
  assert.equal(game.sofascore.sync.homeTeam, false);
  assert.equal(game.sofascore.sync.awayTeam, true);
  assert.equal(game.sofascore.sync.teams, true);
  assert.equal(game.sofascore.sync.crests, true);
  assert.equal(game.teams.home.source, 'catalog');
  assert.equal(game.teams.home.name, 'Flamengo');
  assert.equal(game.teams.home.crest, '/fla.png');
  assert.equal(game.teams.away.name, 'TIME VISITANTE');
});

test('aplicar time leva a cidade do Banco (apresentação)', () => {
  const { catalog, game } = fixture();
  catalog.teams[0].city = 'Rio de Janeiro - RJ';
  apply.applyTeamToGame(catalog, catalog.teams[0], 'home', game);
  assert.equal(game.teams.home.city, 'Rio de Janeiro - RJ');
  apply.applyTeamToGame(catalog, { ...catalog.teams[0], city: undefined }, 'away', game);
  assert.equal(game.teams.away.city, '', 'sem cidade no Banco: vazio');
});

test('escalação da casa recebe até 11 titulares com os padrões primeiro', () => {
  const { catalog, game } = fixture();
  apply.applyTeamToGame(catalog, catalog.teams[0], 'home', game);
  const starters = game.lineups.home.starters.filter(player => player.name);
  assert.equal(starters.length, 11);
  const ids = starters.map(player => player.catalogPlayerId);
  assert.ok(ids.includes('p13') && ids.includes('p12'));
  assert.equal(game.lineups.home.bench.length, 3);
  assert.equal(game.lineups.home.coach, 'Técnico');
});

test('aplicar competição marca a fonte Banco', () => {
  const { game } = fixture();
  apply.applyCompetitionToGame({ id: 'liberta', name: 'Libertadores', logo: '/lib.png' }, game);
  assert.equal(game.match.competition, 'Libertadores');
  assert.equal(game.match.competitionSource, 'catalog');
  assert.equal(game.sofascore.sync.competition, false);
});

test('searchTeams põe quem começa com o termo antes de quem só contém', () => {
  const { catalog } = fixture();
  const names = apply.searchTeams(catalog, 'fla').map(team => team.name);
  assert.deepEqual(names, ['Flamengo', 'Bahia Flamengo']);
  assert.deepEqual(apply.searchTeams(catalog, 'sao').map(team => team.id), ['sao-paulo']);
  assert.equal(apply.searchTeams(catalog, '').length, 5);
});

test('findUniqueTeamByName só devolve quando não há ambiguidade', () => {
  const { catalog } = fixture();
  assert.equal(apply.findUniqueTeamByName(catalog, 'Nacional'), null);
  assert.equal(apply.findUniqueTeamByName(catalog, '  SAO paulo ').id, 'sao-paulo');
  assert.equal(apply.findUniqueTeamByName(catalog, 'Palmeiras'), null);
});

const plain = value => JSON.parse(JSON.stringify(value));

test('desligar jogador remove o vínculo dos dois lados e o tira do elenco', () => {
  const { catalog } = fixture();
  catalog.teams[0].playerIds = ['p13'];
  apply.setPlayerLink(catalog, 'flamengo', 'p13', false);
  assert.deepEqual(plain(catalog.teams[0].playerIds), []);
  assert.deepEqual(plain(catalog.teams[0].defaultStarterIds), ['p12']);
  assert.deepEqual(plain(catalog.players[13].memberships), []);
  assert.ok(!apply.rosterForTeam(catalog, catalog.teams[0]).some(player => player.id === 'p13'));
});

test('ligar jogador cria o vínculo na ficha com número e posição padrão', () => {
  const { catalog } = fixture();
  catalog.players[3].memberships = [];
  apply.setPlayerLink(catalog, 'sao-paulo', 'p3', true);
  assert.deepEqual(plain(catalog.teams[4].playerIds), ['p3']);
  assert.deepEqual(plain(catalog.players[3].memberships), [{ teamId: 'sao-paulo', number: '4', position: 'DF', photo: '' }]);
  apply.setPlayerLink(catalog, 'sao-paulo', 'p3', true);
  assert.equal(catalog.players[3].memberships.length, 1);
  assert.deepEqual(plain(catalog.teams[4].playerIds), ['p3']);
});

test('ligar e desligar técnico mexe em coachIds e teamIds juntos', () => {
  const { catalog } = fixture();
  apply.setCoachLink(catalog, 'flamengo', 'c1', false);
  assert.deepEqual(plain(catalog.teams[0].coachIds), []);
  assert.deepEqual(plain(catalog.coaches[0].teamIds), []);
  apply.setCoachLink(catalog, 'sao-paulo', 'c1', true);
  assert.deepEqual(plain(catalog.teams[4].coachIds), ['c1']);
  assert.deepEqual(plain(catalog.coaches[0].teamIds), ['sao-paulo']);
});

test('unlinkTeam solta jogadores, técnicos e competições e conta o que soltou', () => {
  const { catalog } = fixture();
  catalog.competitions = [{ id: 'br', participantIds: ['flamengo', 'sao-paulo'] }];
  const counts = apply.unlinkTeam(catalog, 'flamengo');
  assert.deepEqual(plain(counts), { players: 14, coaches: 1, competitions: 1 });
  assert.ok(catalog.players.every(player => player.memberships.length === 0));
  assert.deepEqual(plain(catalog.coaches[0].teamIds), []);
  assert.deepEqual(plain(catalog.competitions[0].participantIds), ['sao-paulo']);
  assert.equal(catalog.players.length, 14);
});

test('linkCounts conta vínculos de um time sem alterar nada', () => {
  const { catalog } = fixture();
  catalog.competitions = [{ id: 'br', participantIds: ['flamengo'] }];
  assert.deepEqual(plain(apply.linkCounts(catalog, 'flamengo')), { players: 14, coaches: 1, competitions: 1 });
  assert.equal(catalog.players[0].memberships.length, 1);
});

test('aplicar time na casa muda só a fonte da escalação da casa', () => {
  const { catalog, game } = fixture();
  game.lineups.away = { source: 'sofascore', coach: 'Fora' };
  apply.applyTeamToGame(catalog, catalog.teams[0], 'home', game);
  assert.equal(game.lineups.home.source, 'catalog');
  assert.equal(game.lineups.away.source, 'sofascore');
  assert.equal(game.lineups.away.coach, 'Fora');
  assert.equal(game.lineups.sourceMode, 'sofascore');
});

test('findTeamMatch encontra por ID, ID do SofaScore e nome', () => {
  const { catalog } = fixture();
  catalog.teams[0].externalIds = { sofascore: 'sofa_fla' };
  assert.equal(apply.findTeamMatch(catalog, { id: 'flamengo' })?.id, 'flamengo');
  assert.equal(apply.findTeamMatch(catalog, { sofascoreId: 'sofa_fla' })?.id, 'flamengo');
  assert.equal(apply.findTeamMatch(catalog, { name: 'São Paulo' })?.id, 'sao-paulo');
  assert.equal(apply.findTeamMatch(catalog, { name: 'Inexistente' }), null);
});

test('saveTeamFromGame salva time novo e escalação do alimentador sem duplicar', () => {
  const { catalog } = fixture();
  const game = {
    teams: {
      home: { name: 'Arsenal', abbr: 'ARS', crest: 'https://cdn/arsenal.png', primary: '#ef0107', secondary: '#ffffff' }
    },
    lineups: {
      home: {
        formation: '4-3-3',
        coach: 'Arteta M.',
        coachPhoto: 'https://cdn/arteta.png',
        starters: [
          { number: '22', name: 'Raya D.', position: 'GK', externalId: 'fs_raya' },
          { number: '7', name: 'Saka B.', position: 'FW', externalId: 'fs_saka' }
        ],
        bench: [
          { number: '20', name: 'Madueke N.', position: 'FW', externalId: 'fs_madueke' }
        ]
      }
    },
    sofascore: { homeExternalId: 'hA1Zm19f' }
  };

  const initialTeamCount = catalog.teams.length;
  const result = apply.saveTeamFromGame(catalog, game, 'home');
  assert.equal(result.isUpdate, false, 'deve ser novo time');
  assert.equal(catalog.teams.length, initialTeamCount + 1);
  assert.equal(result.team.name, 'Arsenal');
  assert.equal(result.team.externalIds.sofascore, 'hA1Zm19f');
  assert.equal(result.playerCount, 3);
  assert.equal(game.teams.home.catalogTeamId, result.team.id);

  // Segunda chamada: atualizar o mesmo time (ex: adicionando jogador ou mudando número)
  game.lineups.home.bench.push({ number: '29', name: 'Havertz K.', position: 'MF', externalId: 'fs_havertz' });
  const updateResult = apply.saveTeamFromGame(catalog, game, 'home');
  assert.equal(updateResult.isUpdate, true, 'deve atualizar time existente sem duplicar');
  assert.equal(catalog.teams.length, initialTeamCount + 1, 'não pode criar segundo time');
  assert.equal(updateResult.playerCount, 4);
});

test('saveTeamFromGame: atualizar leva o nome e o número novos e os titulares de agora', () => {
  const { catalog } = fixture();
  const game = {
    teams: { home: { name: 'Arsenal' } },
    lineups: { home: { formation: '4-3-3', starters: [{ number: '22', name: 'Raya D.', position: 'GK', externalId: 'fs_raya' }, { number: '7', name: 'Saka B.', position: 'FW', externalId: 'fs_saka' }], bench: [{ number: '20', name: 'Madueke N.', position: 'FW', externalId: 'fs_madueke' }] } }
  };
  apply.saveTeamFromGame(catalog, game, 'home');
  game.lineups.home.starters[1] = { number: '11', name: 'Bukayo Saka', position: 'FW', externalId: 'fs_saka' };
  [game.lineups.home.starters[0], game.lineups.home.bench[0]] = [{ ...game.lineups.home.bench[0] }, { ...game.lineups.home.starters[0] }];
  const { team } = apply.saveTeamFromGame(catalog, game, 'home');
  const saka = catalog.players.find(player => player.externalId === 'fs_saka');
  assert.equal(saka.name, 'Bukayo Saka');
  assert.equal(saka.memberships.find(item => item.teamId === team.id).number, '11');
  const ids = ext => catalog.players.find(player => player.externalId === ext).id;
  assert.deepEqual([...team.defaultStarterIds].sort(), [ids('fs_madueke'), ids('fs_saka')].sort(), 'Raya foi para o banco');
});

test('PES: exclusividade de clube - atleta ligado ao Clube B é desvinculado do Clube A automaticamente', () => {
  const { catalog } = fixture();
  // Time 0: Flamengo (tipo clube), Time 4: São Paulo (tipo clube)
  catalog.teams[0].type = 'club';
  catalog.teams[4].type = 'club';

  // Jogador 0 está inicialmente no Flamengo
  catalog.players[0].memberships = [{ teamId: 'flamengo', number: '10', position: 'MF', photo: '' }];
  catalog.teams[0].playerIds = ['p0'];
  catalog.teams[0].defaultStarterIds = ['p0'];

  assert.ok(apply.rosterForTeam(catalog, catalog.teams[0]).some(p => p.id === 'p0'));
  assert.ok(!apply.rosterForTeam(catalog, catalog.teams[4]).some(p => p.id === 'p0'));

  // Vincula Jogador 0 ao São Paulo (transferência de clube)
  apply.setPlayerLink(catalog, 'sao-paulo', 'p0', true);

  // Agora ele deve estar no São Paulo e NÃO mais no Flamengo
  assert.ok(apply.rosterForTeam(catalog, catalog.teams[4]).some(p => p.id === 'p0'), 'Jogador 0 agora está no São Paulo');
  assert.ok(!apply.rosterForTeam(catalog, catalog.teams[0]).some(p => p.id === 'p0'), 'Jogador 0 foi removido do Flamengo');
  assert.ok(!catalog.teams[0].playerIds.includes('p0'), 'playerIds do Flamengo atualizado');
  assert.ok(!catalog.teams[0].defaultStarterIds.includes('p0'), 'defaultStarterIds do Flamengo limpo');
  assert.equal(catalog.players[0].memberships.filter(m => m.teamId === 'flamengo').length, 0);
  assert.equal(catalog.players[0].memberships.filter(m => m.teamId === 'sao-paulo').length, 1);
});

test('PES: coexistência de Clube e Seleção Nacional para o mesmo atleta', () => {
  const { catalog } = fixture();
  catalog.teams[0].type = 'club'; // Flamengo
  catalog.teams.push({
    id: 'selecao-uruguai',
    name: 'Uruguai',
    abbr: 'URU',
    type: 'national',
    playerIds: [],
    defaultStarterIds: []
  });

  // Jogador Arrascaeta no Flamengo
  catalog.players[0].memberships = [{ teamId: 'flamengo', number: '14', position: 'MF', photo: '' }];
  catalog.teams[0].playerIds = ['p0'];

  // Convoca para a Seleção Uruguaia
  apply.setPlayerLink(catalog, 'selecao-uruguai', 'p0', true);

  // Deve pertencer a ambos, pois um é clube e o outro é seleção nacional!
  const flaRoster = apply.rosterForTeam(catalog, catalog.teams[0]);
  const uruTeam = catalog.teams.find(t => t.id === 'selecao-uruguai');
  const uruRoster = apply.rosterForTeam(catalog, uruTeam);

  assert.ok(flaRoster.some(p => p.id === 'p0'), 'Continua no Flamengo');
  assert.ok(uruRoster.some(p => p.id === 'p0'), 'Também está no Uruguai');
  assert.equal(catalog.players[0].memberships.length, 2, 'Possui 2 vínculos: 1 clube e 1 seleção');
});

test('PES: transferPlayer transfere atômica e explicitamente entre dois clubes', () => {
  const { catalog } = fixture();
  catalog.teams[0].type = 'club'; // Flamengo
  catalog.teams[4].type = 'club'; // São Paulo
  catalog.players[1].memberships = [{ teamId: 'flamengo', number: '9', position: 'FW', photo: '' }];
  catalog.teams[0].playerIds = ['p1'];

  apply.transferPlayer(catalog, 'flamengo', 'sao-paulo', 'p1');

  assert.ok(!apply.rosterForTeam(catalog, catalog.teams[0]).some(p => p.id === 'p1'));
  assert.ok(apply.rosterForTeam(catalog, catalog.teams[4]).some(p => p.id === 'p1'));
});



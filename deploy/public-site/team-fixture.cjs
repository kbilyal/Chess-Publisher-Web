module.exports = {
  id: 'team-swiss-qa',
  slug: 'team-swiss-qa',
  name: 'Team Swiss QA',
  status: 'live',
  location: '',
  federation: 'FID',
  date: '01 Jan 2027',
  format: 'Team Swiss',
  timeControl: '',
  playerCount: 0,
  currentRound: 1,
  rounds: 3,
  revision: 1,
  schemaVersion: 'team-1.0',
  team: {
    schemaVersion: 'team-1.0',
    localEventID: '3dc34376-66e8-4345-8141-66970a85874e',
    name: 'Team Swiss QA',
    start: '2027-01-01T16:50:06Z',
    timeZone: 'Europe/Sofia',
    format: { swiss: { rounds: 3 } },
    boardCount: 2,
    roundCount: 3,
    rankingRound: 1,
    primary: 'matchPoints',
    swissBye: { matchPoints: 1, gameHalves: 2 },
    teams: [
      { id: 't1', number: 1, name: 'Alder', federation: 'BUL', roster: [
        { id: 'p1', name: 'Alder 1', federation: 'BUL', rating: 2200, fideID: 2900001 },
        { id: 'p2', name: 'Alder 2', federation: 'BUL', rating: 2100 },
        { id: 'p3', name: 'Alder 3', federation: 'BUL' }
      ] },
      { id: 't2', number: 2, name: 'Birch', federation: 'GER', roster: [
        { id: 'p4', name: 'Birch 1', federation: 'GER', rating: 2150 },
        { id: 'p5', name: 'Birch 2', federation: 'GER', rating: 2050 }
      ] },
      { id: 't3', number: 3, name: 'Pine', federation: 'FRA', roster: [
        { id: 'p6', name: 'Pine 1', federation: 'FRA' },
        { id: 'p7', name: 'Pine 2', federation: 'FRA' }
      ] }
    ],
    rounds: [{
      number: 1,
      closed: true,
      matches: [{
        fixture: { id: 'm1', first: 't1', second: 't2', firstColour: 'white', table: 1 },
        score: { first: { matchPoints: 2, gameHalves: 3 }, second: { matchPoints: 0, gameHalves: 1 } },
        boards: [
          { number: 1, white: { id: 'p1', name: 'Alder 1', federation: 'BUL', rating: 2200 }, black: { id: 'p4', name: 'Birch 1', federation: 'GER', rating: 2150 }, result: 'whiteWin' },
          { number: 2, white: { id: 'p5', name: 'Birch 2', federation: 'GER', rating: 2050 }, black: { id: 'p2', name: 'Alder 2', federation: 'BUL', rating: 2100 }, result: 'draw' }
        ]
      }],
      unpaired: [{ team: 't3', reason: 'swissBye' }]
    }],
    standings: [
      { teamID: 't1', rank: 1, tied: false, points: { matchPoints: 2, gameHalves: 3 }, tieBreakValues: [1.5, null] },
      { teamID: 't3', rank: 2, tied: false, points: { matchPoints: 1, gameHalves: 2 }, tieBreakValues: [1, 1] },
      { teamID: 't2', rank: 3, tied: false, points: { matchPoints: 0, gameHalves: 1 }, tieBreakValues: [0.5, null] }
    ]
  }
};

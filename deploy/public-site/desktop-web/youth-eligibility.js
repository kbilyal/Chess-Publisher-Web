// Embedded in workspace.html. Compare civil dates without converting time zones.
function cpYouthCutoff(config) {
  const year = specialPrizeYear();
  const start = String(getCurrentTournament()?.settings?.startDate || '').slice(0, 10);
  const firstDay = config?.youthCutoff === 'firstDay';
  const valid = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  const opening = valid(start) ? start : '';
  const latest = opening || year + '-12-31';
  const ages = [8,10,12,14,16,18,20].filter(age => config?.ages?.includes('U' + age));
  const boundary = age => (year - age) + (firstDay ? opening.slice(4) : '-01-01');
  function category(player) {
    const birth = String(player?.birth || '').trim().replaceAll('/', '-');
    const y = playerBirthYear(player);
    if (!y || y > year) return 'Unknown';
    // TRF imports may supply only a year or a year and month. Never
    // manufacture a birthday when the missing part changes the band.
    const yearOnly = /^\d{4}(-00-00)?$/.test(birth);
    const monthOnly = /^\d{4}-(0[1-9]|1[0-2])-00$/.test(birth);
    const known = yearOnly ? birth.slice(0, 4) : monthOnly ? birth.slice(0, 7) : birth;
    if ((!yearOnly && !monthOnly && !valid(birth)) || known > latest) return 'Unknown';
    for (const age of ages) {
      if (firstDay) {
        const cutoff = boundary(age);
        if (!opening || (known.length < 10 && cutoff.startsWith(known))) return 'Unknown';
        if (known > cutoff) return 'U' + age;
      } else if (y >= year - age) return 'U' + age;
    }
    return '-';
  }
  // Keep the youngest matching band as the player's individual category.
  // Only prize eligibility expands to the higher selected age groups.
  const groups = ages.map((age, index) => {
    const first = config.allowHigherYouthGroups === true ? 0 : index;
    const eligible = new Set(ages.slice(first, index + 1).map(a => 'U' + a));
    const upper = first ? boundary(ages[first - 1]) : latest;
    const range = firstDay
      ? (opening ? 'born after ' + boundary(age) + ' through ' + upper : 'start date required')
      : 'birth years ' + (year - age) + '–' + (first ? year - ages[first - 1] - 1 : year);
    return { name: 'U' + age + ' (' + range + ')', test: player => eligible.has(category(player)) };
  });
  const help = firstDay
    ? (opening ? 'Age on ' + opening + ' applies through the last round. U8 requires birth after ' +
      boundary(8) + '. Enter full dates for cutoff years. Uncertain entries are excluded.'
      : 'Set a tournament start date to enable first-day youth prizes.')
    : 'For ' + year + ', U8 includes birth years ' + (year - 8) + '–' + year +
      '. Turning eight during the year does not change eligibility.';
  return { category, groups, help };
}

function cpRenderYouthCutoff(config) {
  document.getElementById('allowHigherYouthGroups').checked = config.allowHigherYouthGroups === true;
  setVal('youthCutoff', config.youthCutoff === 'firstDay' ? 'firstDay' : 'calendar');
  document.getElementById('youthCutoffHelp').textContent = cpYouthCutoff(config).help;
}

function cpStandingsAgeCategoryLookup(){
  const tournament = getCurrentTournament();
  const config = tournament?.specialPrizeConfig || {};
  const ages = config.ages?.length ? config.ages : ['U8','U10','U12','U14','U16','U18','U20','50+','65+'];
  const options = {...config, ages};
  const youth = cpYouthCutoff(options);
  const categories = specialPrizeAgeCategories(options);
  const registeredByKey = new Map((tournament?.players || []).map((p,i) => [playerKey(p,i),p]));
  return player => {
    const birth = registeredByKey.get(player.key)?.birth ?? player.birth;
    const record = {birth};
    const category = categories.find(c => c.test(record));
    return category ? category.name.split(' ')[0] : youth.category(record);
  };
}

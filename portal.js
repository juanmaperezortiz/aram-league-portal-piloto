import { parsePublicationJson, validateManifest, validateSnapshot } from './contract.mjs';

const view = document.querySelector('#view');
const status = document.querySelector('#status');
const updated = document.querySelector('#updated');
const version = document.querySelector('#version');
const reload = document.querySelector('#reload');
const pages = ['resumen', 'clasificacion', 'jornadas', 'participantes', 'eliminatorias'];
const filter = { phase: '', round: '', player: '', profile: '' };
const phaseNames = { Swiss: 'Suizo', LastChance: 'Last Chance', Playoffs: 'Playoffs' };
const progressNames = { Swiss: 'Suizo', Direct: 'Clasificación directa', LastChance: 'Last Chance',
    Playoffs: 'Playoffs', Eliminated: 'Eliminado', Champion: 'Campeón', Withdrawn: 'Retirado' };
const bountyNames = { None: 'Sin Bounty', TacticalMaster: 'Maestría táctica', Exterminator: 'Exterminador',
    ObjectiveSecured: 'Objetivo asegurado' };
const stages = { Declaring: 'Declaraciones abiertas', Resolving: 'Asignaciones en resolución',
    AssignmentsFinal: 'Asignaciones finales', Played: 'Jugado', NoGame: 'No jugado' };
const outcomes = { Played: 'Resultado validado', UnilateralAbsence: 'Ausencia unilateral', BilateralAbsence: 'Ausencia bilateral' };
const passNames = { SwissOrdinaryBye: 'Descanso histórico (3 PT)', SwissVoluntaryBye: 'Descanso histórico (3 PT)', LastChancePass: 'Pase Last Chance',
    LastChanceAdditionalPass: 'Pase adicional de Last Chance', PlayoffPass: 'Pase de Playoffs sin juego' };
const moveNames = { OpeningCoins: 'Monedas iniciales', ActionCharge: 'Cargo ARAM', Participation: 'Participación',
    Bounty: 'Recompensa Bounty', Refund: 'Devolución', BountyAdjustment: 'Ajuste de Bounty' };
const actionName = name => name === 'DoubleDraft' ? 'Double Draft' : name;
const localTime = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid' });
const date = value => localTime.format(new Date(value));
let data;
let players;

function node(tag, value = '', css = '') {
    const element = document.createElement(tag);
    if (value !== '') element.textContent = value;
    if (css) element.className = css;
    return element;
}

function alias(id) {
    const link = node('a', players.get(id).alias, 'alias');
    link.href = '#participantes/' + id;
    return link;
}

function paragraph(container, value, css) { container.append(node('p', value, css)); }

function heading(parent, title, size = 'h1', css = '') {
    const section = node('section', '', css);
    section.append(node(size, title));
    parent.append(section);
    return section;
}

function table(parent, title, columns, rows) {
    const scroller = node('div', '', 'table-scroll');
    scroller.tabIndex = 0;
    scroller.setAttribute('role', 'region');
    scroller.setAttribute('aria-label', title);
    const table = node('table');
    const head = table.createTHead().insertRow();
    for (const column of columns) {
        const cell = node('th', column);
        cell.scope = 'col';
        head.append(cell);
    }
    const body = table.createTBody();
    for (const values of rows) {
        const row = body.insertRow();
        for (const value of values) {
            const cell = row.insertCell();
            if (value instanceof Node) cell.append(value);
            else cell.textContent = value;
        }
    }
    scroller.append(table);
    parent.append(scroller);
}

function selector(parent, label, name, items, change) {
    const field = node('label', label);
    const select = node('select');
    select.name = name;
    for (const [value, label] of items) {
        const option = node('option', label);
        option.value = value;
        select.append(option);
    }
    select.value = filter[name];
    select.addEventListener('change', () => {
        filter[name] = select.value;
        change();
        view.querySelector('select[name="' + name + '"]')?.focus();
    });
    field.append(select);
    parent.append(field);
}

const roundKey = round => round.phase + '/' + round.number;
const roundName = round => phaseNames[round.phase] + ' · ' + (round.final ? 'Final' : 'Jornada ' + round.number);
const roundLink = (round, text) => {
    const link = node('a', text);
    link.href = '#jornadas/' + roundKey(round);
    return link;
};
const involved = (match, id) => !id || match.playerA === id || match.playerB === id;
const signed = amount => amount > 0 ? '+' + amount : String(amount);

function dashboard() {
    const current = data.rounds.at(-1);
    const hero = heading(view, data.complete ? 'Liga finalizada' :
        current ? phaseNames[current.phase] : data.swissClosed ? 'Suizo cerrado' : 'Preparación de la liga', 'h1', 'hero');
    if (data.championId) {
        const winner = node('p', 'Campeón · ');
        winner.append(alias(data.championId));
        hero.append(winner);
    } else if (data.complete) {
        paragraph(hero, 'Liga concluida sin campeón.');
    }
    if (current) {
        const latest = node('p');
        latest.append(roundLink(current, roundName(current)));
        hero.append(latest, node('strong', bountyNames[current.bounty]));
    }
    const cards = node('div', '', 'grid');
    for (const [title, hash, detail] of [
        ['Clasificación suiza', 'clasificacion', data.swissClosed ? 'Clasificación definitiva' : 'Posiciones y puntuación'],
        ['Participantes', 'participantes', 'Historial y saldo ARAM publicado'],
        ['Eliminatorias', 'eliminatorias', 'Last Chance y Playoffs Top ' + data.playoffSize]
    ]) {
        const card = node('section', '', 'card');
        const header = node('h2');
        const link = node('a', title);
        link.href = '#' + hash;
        header.append(link);
        card.append(header);
        paragraph(card, detail, 'quiet');
        cards.append(card);
    }
    view.append(cards);
}

function standings() {
    const section = heading(view, data.swissClosed ? 'Clasificación suiza definitiva' : 'Clasificación suiza');
    if (data.championId) {
        const winner = node('p', 'Campeón · ');
        winner.append(alias(data.championId));
        section.append(winner);
    }
    if (data.swissClosed) {
        const bracket = node('a', 'Ver cuadro de eliminatorias');
        bracket.href = '#eliminatorias';
        section.append(bracket);
    }
    const neutral = !data.swissClosed && !data.standings.some(row => row.playedMatches > 0 || row.tournamentPoints > 0);
    if (neutral) paragraph(section, 'Orden alfabético hasta que haya puntuación.', 'quiet');
    const exact = value => value ? value.denominator === '1' ? value.numerator : value.numerator + '/' + value.denominator : '—';
    const rows = neutral ? sortedPlayers().map(player => ({ playerId: player.id })) : data.standings;
    table(section, 'Clasificación suiza', ['Pos.', 'Alias', 'PT', 'PJ', 'PV a favor', 'Máx. Tac Ops', 'PV en contra', 'Saldo ARAM', 'Estado'],
        rows.map(row => {
            const player = players.get(row.playerId);
            const provisional = !neutral && row.resolution !== 'Ranked';
            const position = neutral || !data.swissClosed && row.playedMatches === 0 && (!provisional || row.first === row.last) ? '—' :
                row.first === row.last ? String(row.first) : row.first + '–' + row.last;
            return [position, alias(row.playerId), row.tournamentPoints ?? 0, row.playedMatches ?? 0, exact(row.pointsFor),
                exact(row.maxedTac), exact(row.pointsAgainst), player.balance,
                playerStatus(player)];
        }));
}

const sortedPlayers = () => [...data.players].sort((a, b) => a.alias.localeCompare(b.alias, 'es'));

function playerStatus(player) {
    const confirmedDirect = data.direct.includes(player.id);
    const knockoutPublished = data.rounds.some(round => round.phase !== 'Swiss');
    if (!knockoutPublished && ['Direct', 'LastChance'].includes(player.progress)) return '—';
    if (player.progress) return progressNames[player.progress];
    if (player.id === data.championId) return 'Campeón';
    if (!player.active) return 'Retirado';
    if (data.complete) return 'Eliminado';
    if (data.seeds.some(seed => seed.playerId === player.id)) return 'Playoffs';
    return confirmedDirect ? 'Clasificación directa' : '—';
}

function scoreText(score) {
    return score.total + ' PV · Crit ' + score.crit + ' · Tac ' + score.tac + ' · Kill ' + score.kill +
        ' · Primary ' + score.primary + ' · Bonus ' + score.bonus;
}

function matchCard(match, { bracket = false } = {}) {
    const card = node('article', '', 'card');
    card.dataset.match = match.id;
    const title = node('h3');
    const entrant = id => {
        const seed = bracket ? data.seeds.find(seed => seed.playerId === id) : null;
        if (seed) title.append('(' + seed.number + ') ');
        title.append(alias(id));
    };
    entrant(match.playerA);
    title.append(' vs ');
    entrant(match.playerB);
    card.append(title);
    const { result, encounter } = match;
    paragraph(card, result ? outcomes[result.kind] + (result.advancementPending ? ' · Avance pendiente' : '') :
        encounter ? stages[encounter.stage] : 'Resultado pendiente', 'quiet');
    if (result?.winnerId) {
        const winner = node('p', 'Victoria · ');
        winner.append(alias(result.winnerId));
        card.append(winner);
    } else if (result?.kind === 'Played') {
        paragraph(card, 'Empate');
    }
    if (result?.corrections)
        paragraph(card, 'Correcciones: ' + result.corrections + ' · ' + outcomes[result.kind], 'quiet');
    for (const [id, assignment, score] of [[match.playerA, encounter?.a, result?.a], [match.playerB, encounter?.b, result?.b]]) {
        if (!assignment && !score) continue;
        const line = node('p');
        line.append(alias(id));
        if (assignment) line.append(' · Inicial: ' + assignment.initial + ' · Final: ' + (assignment.final ?? '—'));
        if (score) line.append(node('span', ' · ' + scoreText(score), 'score'));
        card.append(line);
    }
    for (const action of encounter?.actions ?? []) {
        const line = node('p');
        line.append(alias(action.playerId), ' · ' + actionName(action.action) + ' (' + action.cost + ')');
        if (action.targetId !== action.playerId) line.append(' → ', alias(action.targetId));
        card.append(line);
    }
    return card;
}

function showRound(parent, round, player = '', bracket = false) {
    const section = heading(parent, roundName(round), bracket ? 'h3' : 'h2', 'round');
    const status = round.branches && !round.matches.length ? 'Sin partidas' :
        round.resultsComplete ? 'Resultados completos' : 'Resultados pendientes';
    paragraph(section, bountyNames[round.bounty] + ' · ' + status, 'quiet');
    if (round.dates) {
        const { opensAt, declarationsCutoff, draftCutoff, reportCutoff } = round.dates;
        paragraph(section, 'Calendario histórico · Apertura ' + date(opensAt) + ' · Declaraciones antes de ' + date(declarationsCutoff) +
            ' · Double Draft antes de ' + date(draftCutoff) + ' · Reportes antes de ' + date(reportCutoff) + ' (hora peninsular)', 'dates');
    }
    if (round.branches) {
        for (const branch of round.branches) {
            if (player && branch.playerA !== player && branch.playerB !== player) continue;
            const label = 'Rama ' + branch.slot + (branch.seedA === null ? '' : ' · Cabezas ' + branch.seedA + '–' + branch.seedB);
            if (branch.kind === 'Match') {
                const match = round.matches.find(item => item.id === branch.id);
                const card = matchCard(match, { bracket });
                card.prepend(node('p', label, 'quiet'));
                section.append(card);
            } else if (branch.kind === 'Pass') {
                const vacant = branch.playerA === null ? branch.seedA : branch.seedB;
                showPass(round.passes.find(pass => pass.id === branch.id),
                    label + (vacant === null ? ' · Entrada vacante' : ' · Cabeza ' + vacant + ' vacante'));
            } else {
                paragraph(section, label + ' · Rama vacante', 'card');
            }
        }
        return;
    }
    for (const id of (round.nonPlaying ?? []).filter(id => !player || id === player)) {
        const item = node('p', 'No juega esta jornada · ', 'card');
        item.append(alias(id));
        section.append(item);
    }
    for (const pass of round.passes.filter(pass => !player || pass.playerId === player)) showPass(pass);
    for (const match of round.matches.filter(match => involved(match, player))) section.append(matchCard(match, { bracket }));

    function showPass(pass, label = '') {
        const item = node('p', passNames[pass.kind] + ' · ', 'card');
        item.append(alias(pass.playerId));
        if (label) item.append(' · ' + label);
        section.append(item);
    }
}

function includesPlayer(round, player) {
    return round.matches.some(match => involved(match, player)) || round.passes.some(pass => pass.playerId === player) ||
        round.nonPlaying?.includes(player);
}

function rounds() {
    const section = heading(view, 'Jornadas');
    const controls = node('div', '', 'filters');
    section.append(controls);
    selector(controls, 'Fase', 'phase', [['', 'Todas'], ...Object.entries(phaseNames)], () => {
        filter.round = '';
        location.hash = 'jornadas';
        render();
    });
    const inPhase = data.rounds.filter(round => !filter.phase || round.phase === filter.phase);
    selector(controls, 'Jornada', 'round', [['', 'Todas'], ...inPhase.map(round => [roundKey(round), roundName(round)])], render);
    selector(controls, 'Participante', 'player', [['', 'Todos'], ...data.players.map(player => [player.id, player.alias])], render);
    const visible = inPhase.filter(round => (!filter.round || roundKey(round) === filter.round) &&
        (!filter.player || includesPlayer(round, filter.player)));
    if (!visible.length) paragraph(section, 'No hay jornadas publicadas con estos filtros.');
    for (const round of visible) showRound(section, round, filter.player);
}

function profiles(requested) {
    const section = heading(view, 'Participantes');
    if (!players.has(requested)) {
        table(section, 'Participantes y saldos publicados', ['Alias', 'Saldo ARAM'],
            sortedPlayers().map(player => [alias(player.id), player.balance]));
        return;
    }
    filter.profile = requested;
    const all = node('a', 'Ver todos los participantes');
    all.href = '#participantes';
    section.append(all);
    const controls = node('div', '', 'filters');
    section.append(controls);
    selector(controls, 'Alias', 'profile', data.players.map(player => [player.id, player.alias]), () => {
        location.hash = 'participantes/' + filter.profile;
    });
    const player = players.get(filter.profile);
    if (!player) return;
    const factions = data.rounds.flatMap(round => round.matches
        .filter(match => involved(match, player.id) && match.result?.kind === 'Played')
        .map(match => [roundLink(round, roundName(round)),
            (match.playerA === player.id ? match.encounter?.a : match.encounter?.b)?.final]));
    const profile = heading(section, player.alias, 'h2', 'card');
    paragraph(profile, playerStatus(player) + ' · Saldo publicado: ' + player.balance + ' monedas');
    const played = heading(section, 'Facciones jugadas', 'h2');
    if (factions.length) table(played, 'Facciones jugadas por jornada', ['Jornada', 'Facción'], factions);
    else paragraph(played, 'Aún no hay partidas jugadas.', 'quiet');
    const wallet = heading(section, 'Movimientos publicados', 'h2');
    table(wallet, 'Movimientos publicados', ['Jornada', 'Concepto', 'Monedas'],
        data.movements.filter(movement => movement.playerId === player.id).map(movement => {
            const round = data.rounds.find(round => round.number === movement.round && round.phase === movement.phase);
            const concepts = [moveNames[movement.kind], movement.action ? actionName(movement.action) : '',
                movement.bounty && movement.bounty !== 'None' ? bountyNames[movement.bounty] : ''];
            return [round ? roundLink(round, roundName(round)) : '—', concepts.filter(Boolean).join(' · '), signed(movement.amount)];
        }));
    const history = heading(section, 'Historial de jornadas', 'h2');
    for (const round of data.rounds.filter(round => includesPlayer(round, player.id))) showRound(history, round, player.id);
}

function knockouts() {
    const section = heading(view, 'Eliminatorias');
    if (data.championId) {
        const winner = node('p', 'Campeón · ');
        winner.append(alias(data.championId));
        section.append(winner);
    }
    if (data.direct.length) {
        const direct = heading(section, 'Clasificación directa confirmada', 'h2', 'card');
        const list = node('ul');
        for (const id of data.direct) {
            const item = node('li');
            item.append(alias(id));
            if (!players.get(id).active) item.append(' · Retirado');
            list.append(item);
        }
        direct.append(list);
    }
    for (const phase of ['LastChance', 'Playoffs']) {
        const rounds = data.rounds.filter(round => round.phase === phase);
        const title = phaseNames[phase] + (phase === 'Playoffs' ? ' · Top ' + data.playoffSize : '');
        const group = heading(section, title, 'h2');
        if (!rounds.length) paragraph(group, 'Cuadro pendiente de publicación.', 'quiet');
        if (phase === 'Playoffs' && data.seeds.length) {
            table(group, 'Siembra confirmada', ['Semilla', 'Alias', 'Clasificación'],
                data.seeds.map(seed => [seed.number, alias(seed.playerId), data.direct.includes(seed.playerId) ? 'Directa' : 'Last Chance']));
        }
        const bracket = node('div', '', 'bracket');
        group.append(bracket);
        for (const round of rounds) showRound(bracket, round, '', true);
        if (rounds.length && !rounds.at(-1).final && !data.complete &&
            (phase === 'Playoffs' || !data.seeds.length))
            paragraph(group, 'Los siguientes cruces o vacantes se mostrarán al publicarse.', 'quiet');
    }
}

function render() {
    if (!data) return;
    view.replaceChildren();
    const [page, ...route] = location.hash.slice(1).split('/');
    const active = pages.includes(page) ? page : 'resumen';
    for (const link of document.querySelectorAll('.tabs a')) {
        if (link.hash === '#' + active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    }
    if (active === 'jornadas' && route.length) {
        const round = data.rounds.find(round => roundKey(round) === route.join('/'));
        if (round) { filter.phase = round.phase; filter.round = roundKey(round); filter.player = ''; }
    }
    if (active === 'resumen') dashboard();
    if (active === 'clasificacion') standings();
    if (active === 'jornadas') rounds();
    if (active === 'participantes') profiles(route[0]);
    if (active === 'eliminatorias') knockouts();
    // Normalize round deep links after reading them so filter changes stay in control.
    if (active === 'jornadas' && route.length) history.replaceState(null, '', '#jornadas');
}

async function get(name) {
    const response = await fetch(new URL(name, import.meta.url), { cache: 'no-store', credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw new Error('Publicación no disponible');
    return response;
}

async function load() {
    reload.disabled = true;
    data = undefined;
    updated.textContent = '';
    version.textContent = '';
    view.replaceChildren();
    status.hidden = false;
    status.textContent = 'Cargando la instantánea pública…';
    try {
        const live = location.pathname.startsWith('/consulta/') ? await (await get('./instantanea.json')).json() : null;
        const manifest = parsePublicationJson(live ? live.manifest : await (await get('./publication.json')).text());
        validateManifest(manifest);
        const bytes = live ? new TextEncoder().encode(live.snapshot) : await (await get('./snapshot.json')).arrayBuffer();
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
        if (hex !== manifest.contentId) throw new Error('Instantánea incoherente');
        data = validateSnapshot(parsePublicationJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), manifest);
        players = new Map(data.players.map(player => [player.id, player]));
        updated.textContent = 'Actualizado ' + date(data.updatedAt);
        version.textContent = ' · Reglamento ' + data.rulesVersion + ' · Rev. ' + data.revision +
            (data.calendarRevision ? ' · Calendario histórico ' + data.calendarRevision : '');
        render();
        status.hidden = true;
    } catch {
        data = undefined;
        updated.textContent = '';
        version.textContent = '';
        view.replaceChildren();
        status.textContent = 'La instantánea pública no está disponible o no coincide con la publicación. Vuelve a cargar los datos.';
    } finally {
        reload.disabled = false;
    }
}

window.addEventListener('hashchange', render);
document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    document.querySelector('#contenido').focus();
});
reload.addEventListener('click', load);
await load();

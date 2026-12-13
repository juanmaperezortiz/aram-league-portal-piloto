export const assets = ['.nojekyll', 'index.html', 'portal.css', 'portal.js', 'contract.mjs'];
export const payloadFiles = [...assets, 'snapshot.json'];
export const files = [...payloadFiles, 'publication.json'];
export const manifestVersion = 2;
export const digestPattern = /^[a-f0-9]{64}$/;
export const leaguePattern = /^l_[a-f0-9]{32}$/;

export function parsePublicationJson(text) {
    const data = JSON.parse(text);
    // JSON.parse accepts duplicate properties. Scan the already parsed JSON so
    // the bytes cannot carry hidden fields that the schema checker never sees.
    const tokens = /"(?:[^"\\]|\\.)*"|[{}\[\]:,]/gs;
    const objects = [];
    for (const token of text.matchAll(tokens)) {
        const value = token[0];
        if (value === '{') objects.push(new Set());
        else if (value === '[') objects.push(null);
        else if (value === '}' || value === ']') objects.pop();
        else if (value.startsWith('"') && /^\s*:/.test(text.slice(token.index + value.length))) {
            const keys = objects.at(-1);
            requireValue(keys instanceof Set);
            unique(keys, JSON.parse(value));
        }
    }
    return data;
}

const id = kind => new RegExp('^' + kind + '_[a-f0-9]{32}$');
const object = (value, fields) => {
    requireValue(value !== null && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field)));
};
const requireValue = condition => {
    if (!condition) throw new Error('El paquete contiene datos incompatibles.');
};
const flag = value => requireValue(typeof value === 'boolean');
const number = (value, min = 0) => requireValue(Number.isSafeInteger(value) && value >= min);
const text = value => requireValue(typeof value === 'string' && value.trim().length > 0);
const format = (pattern, value) => requireValue(typeof value === 'string' && pattern.test(value));
const one = (options, value) => requireValue(options.includes(value));
const optional = (value, check) => { if (value !== null) check(value); };
const array = (value, check) => { requireValue(Array.isArray(value)); value.forEach(check); };
const instant = value => {
    format(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?(?:Z|[+-]\d\d:\d\d)$/, value);
    requireValue(Number.isFinite(Date.parse(value)));
};
const phase = value => one(['Swiss', 'LastChance', 'Playoffs'], value);
const bounty = value => one(['None', 'TacticalMaster', 'Exterminator', 'ObjectiveSecured'], value);
const action = value => one(['None', 'Reroll', 'DoubleDraft', 'Veto', 'Underdog'], value);
const unique = (set, value) => { requireValue(!set.has(value)); set.add(value); };

const legacyManifestFields = ['schemaVersion', 'leagueId', 'revision', 'calendarRevision', 'contentId', 'exportedAt'];
const manifestFields = ['manifestVersion', ...legacyManifestFields.slice(0, -1), 'packageId', 'exportedAt'];

export function packageIdentityFrame(digestOf) {
    return 'aram-portal-package-v2\n' + payloadFiles.map(name => name + ':' + digestOf(name) + '\n').join('');
}

export function encodeManifest(manifest) {
    return JSON.stringify(Object.fromEntries(manifestFields.map(key => [key, manifest[key]])));
}

export function validateManifest(manifest, { allowLegacy = false } = {}) {
    const legacy = allowLegacy && manifest !== null && typeof manifest === 'object' &&
        !Object.hasOwn(manifest, 'manifestVersion');
    object(manifest, legacy ? legacyManifestFields : manifestFields);
    if (!legacy) {
        requireValue(manifest.manifestVersion === manifestVersion);
        format(digestPattern, manifest.packageId);
        format(/Z$/, manifest.exportedAt);
    }
    one(legacy ? [1] : [1, 2, 3, 4], manifest.schemaVersion);
    format(leaguePattern, manifest.leagueId);
    number(manifest.revision, 1);
    number(manifest.calendarRevision);
    format(digestPattern, manifest.contentId);
    instant(manifest.exportedAt);
}

export function validateSnapshot(data, manifest, options) {
    validateManifest(manifest, options);
    object(data, ['schemaVersion', 'leagueId', 'rulesVersion', 'revision', 'calendarRevision', 'updatedAt',
        'swissRounds', 'playoffSize', 'swissClosed', 'complete', 'championId', 'players', 'standings',
        'rounds', 'movements', 'direct', 'seeds']);
    for (const field of ['schemaVersion', 'leagueId', 'revision', 'calendarRevision'])
        requireValue(data[field] === manifest[field]);
    text(data.rulesVersion);
    instant(data.updatedAt);
    number(data.swissRounds, 1);
    one([4, 8], data.playoffSize);
    flag(data.swissClosed);
    flag(data.complete);

    const playerIds = new Set();
    array(data.players, player => {
        const fields = ['id', 'alias', 'active', 'balance'];
        object(player, data.schemaVersion >= 3 ? [...fields, 'progress'] : fields);
        format(id('p'), player.id);
        unique(playerIds, player.id);
        text(player.alias);
        flag(player.active);
        number(player.balance, Number.MIN_SAFE_INTEGER);
        if (data.schemaVersion >= 3) {
            one(['Swiss', 'Direct', 'LastChance', 'Playoffs', 'Eliminated', 'Champion', 'Withdrawn'], player.progress);
            requireValue((player.progress === 'Champion') === (player.id === data.championId));
        }
    });
    const player = value => requireValue(playerIds.has(value));
    optional(data.championId, player);
    requireValue(data.complete || data.championId === null);

    const ranks = new Set();
    array(data.standings, row => {
        object(row, ['playerId', 'first', 'last', 'resolution', 'tournamentPoints', 'playedMatches',
            'pointsFor', 'maxedTac', 'pointsAgainst']);
        player(row.playerId);
        unique(ranks, row.playerId);
        number(row.first, 1);
        number(row.last, row.first);
        one(['Ranked', 'PendingPlayedHistory', 'PendingRecordedDraw'], row.resolution);
        number(row.tournamentPoints);
        number(row.playedMatches);
        for (const value of [row.pointsFor, row.maxedTac, row.pointsAgainst])
            optional(value, fraction => {
                object(fraction, ['numerator', 'denominator']);
                format(/^-?\d+$/, fraction.numerator);
                format(/^[1-9]\d*$/, fraction.denominator);
            });
    });

    const matchIds = new Map(), roundKeys = new Set(), passes = new Set(), vacancies = new Set();
    array(data.rounds, round => {
        const fields = ['phase', 'number', 'final', 'bounty', 'resultsComplete', 'dates', 'matches', 'passes'];
        const withBranches = data.schemaVersion >= 2 && round?.phase === 'Playoffs' && Object.hasOwn(round, 'branches');
        const withNonPlaying = data.schemaVersion >= 4 && round?.phase === 'Swiss' && Object.hasOwn(round, 'nonPlaying');
        if (withBranches) fields.push('branches');
        if (withNonPlaying) fields.push('nonPlaying');
        object(round, fields);
        phase(round.phase);
        number(round.number, 1);
        flag(round.final);
        bounty(round.bounty);
        flag(round.resultsComplete);
        const key = round.phase + '/' + round.number;
        unique(roundKeys, key);
        optional(round.dates, dates => {
            object(dates, ['monday', 'opensAt', 'declarationsCutoff', 'draftCutoff', 'reportCutoff']);
            format(/^\d{4}-\d\d-\d\d$/, dates.monday);
            const times = [dates.opensAt, dates.declarationsCutoff, dates.draftCutoff, dates.reportCutoff];
            times.forEach(instant);
            requireValue(times.every((time, index) => !index || Date.parse(time) > Date.parse(times[index - 1])));
        });
        const entrants = new Set();
        array(round.matches, match => {
            object(match, ['id', 'playerA', 'playerB', 'encounter', 'result']);
            format(id('m'), match.id);
            requireValue(!matchIds.has(match.id));
            matchIds.set(match.id, key);
            const paired = value => one([match.playerA, match.playerB], value);
            for (const entrant of [match.playerA, match.playerB]) {
                player(entrant);
                unique(entrants, entrant);
            }
            optional(match.encounter, encounter => {
                object(encounter, ['stage', 'a', 'b', 'actions']);
                one(['Declaring', 'Resolving', 'AssignmentsFinal', 'Played', 'NoGame'], encounter.stage);
                for (const [assignment, entrant] of [[encounter.a, match.playerA], [encounter.b, match.playerB]]) {
                    object(assignment, ['playerId', 'initial', 'final']);
                    requireValue(assignment.playerId === entrant);
                    text(assignment.initial);
                    optional(assignment.final, text);
                }
                array(encounter.actions, item => {
                    object(item, ['playerId', 'targetId', 'action', 'cost']);
                    paired(item.playerId);
                    paired(item.targetId);
                    action(item.action);
                    number(item.cost);
                });
            });
            optional(match.result, result => {
                object(result, ['kind', 'winnerId', 'a', 'b', 'advancementPending', 'corrections']);
                one(['Played', 'UnilateralAbsence', 'BilateralAbsence'], result.kind);
                optional(result.winnerId, paired);
                flag(result.advancementPending);
                number(result.corrections);
                for (const score of [result.a, result.b]) {
                    requireValue((score !== null) === (result.kind === 'Played'));
                    optional(score, value => {
                        object(value, ['crit', 'tac', 'kill', 'primary', 'bonus', 'total']);
                        for (const field of ['crit', 'tac', 'kill', 'bonus', 'total']) number(value[field]);
                        one(['Crit', 'Tac', 'Kill'], value.primary);
                    });
                }
            });
        });
        array(round.passes, pass => {
            object(pass, ['id', 'playerId', 'kind']);
            format(id('x'), pass.id);
            unique(passes, pass.id);
            player(pass.playerId);
            unique(entrants, pass.playerId);
            const kinds = data.schemaVersion === 1 ? ['SwissOrdinaryBye', 'SwissVoluntaryBye', 'LastChancePass'] :
                ['SwissOrdinaryBye', 'SwissVoluntaryBye', 'LastChancePass', 'LastChanceAdditionalPass', 'PlayoffPass'];
            one(kinds, pass.kind);
            if (pass.kind === 'PlayoffPass') requireValue(withBranches);
        });
        if (withNonPlaying) {
            requireValue(round.matches.length > 0 && round.passes.length === 0);
            array(round.nonPlaying, entrant => {
                player(entrant);
                unique(entrants, entrant);
            });
            requireValue(round.nonPlaying.length > 0);
        }
        if (withBranches) {
            const used = new Set();
            array(round.branches, (branch, index) => {
                object(branch, ['slot', 'id', 'kind', 'playerA', 'playerB', 'seedA', 'seedB']);
                requireValue(branch.slot === index + 1);
                unique(used, branch.id);
                one(['Match', 'Pass', 'Vacant'], branch.kind);
                if (branch.kind === 'Match') {
                    const match = round.matches.find(item => item.id === branch.id);
                    requireValue(match && match.playerA === branch.playerA && match.playerB === branch.playerB);
                } else if (branch.kind === 'Pass') {
                    const pass = round.passes.find(item => item.id === branch.id);
                    requireValue(pass?.kind === 'PlayoffPass' && (branch.playerA === null) !== (branch.playerB === null) &&
                        pass.playerId === (branch.playerA ?? branch.playerB));
                } else {
                    format(id('v'), branch.id);
                    unique(vacancies, branch.id);
                    requireValue(branch.playerA === null && branch.playerB === null);
                }
                for (const seed of [branch.seedA, branch.seedB]) {
                    requireValue((seed !== null) === (round.number === 1));
                    optional(seed, value => { number(value, 1); requireValue(value <= data.playoffSize); });
                }
            });
            requireValue(round.branches.length > 0 && [...round.matches, ...round.passes].every(item => used.has(item.id)));
            if (!round.matches.length)
                requireValue(round.dates === null && round.bounty === 'None' && round.resultsComplete);
        }
    });

    array(data.movements, movement => {
        object(movement, ['playerId', 'matchId', 'phase', 'round', 'kind', 'amount', 'action', 'bounty']);
        player(movement.playerId);
        const key = movement.phase + '/' + movement.round;
        requireValue(movement.phase === null && movement.round === null || roundKeys.has(key));
        optional(movement.matchId, match => requireValue(matchIds.get(match) === key));
        one(['OpeningCoins', 'ActionCharge', 'Participation', 'Bounty', 'Refund', 'BountyAdjustment'], movement.kind);
        number(movement.amount, Number.MIN_SAFE_INTEGER);
        optional(movement.action, action);
        optional(movement.bounty, bounty);
    });
    const direct = new Set(), seedNames = new Set(), seedNumbers = new Set();
    const seedOwners = new Map();
    array(data.direct, entrant => { player(entrant); unique(direct, entrant); });
    array(data.seeds, seed => {
        object(seed, ['number', 'playerId']);
        number(seed.number, 1);
        requireValue(seed.number <= data.playoffSize);
        player(seed.playerId);
        unique(seedNames, seed.playerId);
        unique(seedNumbers, seed.number);
        seedOwners.set(seed.number, seed.playerId);
    });
    const firstPlayoff = data.rounds.find(round => round.phase === 'Playoffs' && round.number === 1);
    if (firstPlayoff?.branches) {
        const seeds = new Set();
        for (const branch of firstPlayoff.branches) {
            unique(seeds, branch.seedA);
            unique(seeds, branch.seedB);
            requireValue(branch.playerA === (seedOwners.get(branch.seedA) ?? null) &&
                branch.playerB === (seedOwners.get(branch.seedB) ?? null));
        }
        requireValue(seeds.size === data.playoffSize);
    }
    requireValue(!data.seeds.length || data.rounds.some(round => round.phase === 'Playoffs'));
    return data;
}

import test from 'ava';
import GroundCommandParser from '../../src/assets/scripts/client/ground/GroundCommandParser';
import { GROUND_ERROR } from '../../src/assets/scripts/client/ground/constants/groundConstants';

const parse = (command) => new GroundCommandParser(command).parse();

test('parses SPAWN with uppercase normalization and no destination', (t) => {
    const result = parse('  spawn  aal123 b738 a1  ');

    t.is(result.command, 'SPAWN');
    t.deepEqual(result.args, {
        callsign: 'AAL123',
        aircraftType: 'B738',
        bay: 'A1',
        destination: null
    });
});

test('parses SPAWN with an optional destination ICAO', (t) => {
    const result = parse('SPAWN AAL123 B738 A1 kjfk');

    t.is(result.args.destination, 'KJFK');
});

test('parses no-argument ground commands', (t) => {
    ['BAYS', 'CLEARTRAFFIC', 'HELP'].forEach((command) => {
        t.deepEqual(parse(command.toLowerCase()), { command, args: [] });
    });
});

test('parses DESPAWN with an uppercase callsign', (t) => {
    t.deepEqual(parse('despawn aal123'), {
        command: 'DESPAWN',
        args: { callsign: 'AAL123' }
    });
});

test('rejects SPAWN with the wrong number of arguments', (t) => {
    ['SPAWN AAL123 B738', 'SPAWN AAL123 B738 A1 KJFK EXTRA'].forEach((command) => {
        const error = t.throws(() => parse(command));

        t.is(error.code, GROUND_ERROR.INVALID_REQUEST);
        t.regex(error.message, /Usage: SPAWN/);
    });
});

test('rejects invalid SPAWN field formats with descriptive errors', (t) => {
    const invalidCommands = [
        ['SPAWN A! B738 A1', /Invalid callsign format/],
        ['SPAWN AAL123 B7$8 A1', /Invalid aircraft type format/],
        ['SPAWN AAL123 B738 A$1', /Invalid parking bay format/],
        ['SPAWN AAL123 B738 A1 KJ1', /Invalid destination ICAO format/]
    ];

    invalidCommands.forEach(([command, message]) => {
        const error = t.throws(() => parse(command));

        t.is(error.code, GROUND_ERROR.INVALID_REQUEST);
        t.regex(error.message, message);
    });
});

test('rejects DESPAWN with wrong arguments or an invalid callsign', (t) => {
    t.regex(t.throws(() => parse('DESPAWN')).message, /Usage: DESPAWN/);
    t.regex(t.throws(() => parse('DESPAWN AAL123 B738')).message, /Usage: DESPAWN/);
    t.regex(t.throws(() => parse('DESPAWN A!')).message, /Invalid callsign format/);
});

test('rejects unknown, empty, and argument-bearing no-arg commands', (t) => {
    t.regex(t.throws(() => parse('')).message, /Empty ground command/);
    t.regex(t.throws(() => parse('HOLD AAL123')).message, /Unknown ground command: HOLD/);
    t.regex(t.throws(() => parse('BAYS A1')).message, /BAYS command takes no arguments/);
    t.regex(t.throws(() => parse('CLEARTRAFFIC all')).message, /CLEARTRAFFIC command takes no arguments/);
    t.regex(t.throws(() => parse('HELP SPAWN')).message, /HELP command takes no arguments/);
});

test('validates pre-parsed command objects so execute cannot bypass the parser', (t) => {
    const parser = new GroundCommandParser();

    t.deepEqual(parser.parseObject({
        command: 'spawn',
        args: { callsign: 'aal123', aircraftType: 'b738', bay: 'a1' }
    }), parse('SPAWN AAL123 B738 A1'));

    const error = t.throws(() => parser.parseObject({
        command: 'SPAWN',
        args: { callsign: 'A!', aircraftType: 'B738', bay: 'A1' }
    }));

    t.is(error.code, GROUND_ERROR.INVALID_REQUEST);
    t.regex(error.message, /Invalid callsign format/);
});

test('parsing is repeatable and does not mutate the parsed command', (t) => {
    const parser = new GroundCommandParser('spawn aal123 b738 a1');
    const first = parser.parse();
    const second = parser.parse();

    t.deepEqual(first, second);
    t.is(parser.rawCommand, 'spawn aal123 b738 a1');
    t.is(first.args.callsign, 'AAL123');
});

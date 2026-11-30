import test from 'ava';
import GroundCommandParser from '../../src/assets/scripts/client/ground/GroundCommandParser';

test('parses spawn command', (t) => {
    const parser = new GroundCommandParser('SPAWN CALLSIGN TYPE BAY');
    const result = parser.parse();
    t.is(result.command, 'spawn');
    t.deepEqual(result.args, ['callsign', 'type', 'bay']);
});

test('parses bays command', (t) => {
    const parser = new GroundCommandParser('BAYS');
    const result = parser.parse();
    t.is(result.command, 'bays');
    t.deepEqual(result.args, []);
});

test('throws on unknown command', (t) => {
    const parser = new GroundCommandParser('INVALID');
    t.throws(() => {
        parser.parse();
    });
});

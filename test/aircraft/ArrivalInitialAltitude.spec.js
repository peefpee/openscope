import ava from 'ava';
import ModeController from '../../src/assets/scripts/client/aircraft/ModeControl/ModeController';
import { MCP_MODE } from '../../src/assets/scripts/client/aircraft/ModeControl/modeControlConstants';
import {
    resolveApproachCeiling,
    resolveApproachFloor
} from '../../src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver';

function makeMockAirport({ icao = 'ymml', ceiling = 19000, floor = 2000, shelves = null } = {}) {
    return {
        icao,
        ctr_ceiling: ceiling,
        minAssignableAltitude: floor,
        maxAssignableAltitude: ceiling,
        positionModel: { elevation: 434 },
        airspace: shelves || [
            {
                name: `${icao.toUpperCase()} TMA`,
                type: 'TMA',
                airspace_class: 'C',
                floor,
                ceiling,
                source: 'imported',
                isPointInside2D: () => true
            }
        ]
    };
}

ava('initialAssignedAltitude = min(cruiseAltitude, approachCeiling) never climbs below-ceiling arrivals', (t) => {
    const melbourne = makeMockAirport({ icao: 'ymml', ceiling: 19000, floor: 2000 });
    const appCeiling = resolveApproachCeiling(melbourne);
    t.is(appCeiling, 19000);

    const cases = [
        { cruise: 35000, expected: 19000 },
        { cruise: 23000, expected: 19000 },
        { cruise: 19000, expected: 19000 },
        { cruise: 15000, expected: 15000 },
        { cruise: 9000, expected: 9000 }
    ];

    cases.forEach(({ cruise, expected }) => {
        const mcp = new ModeController();
        // Without STAR constraint (-1), holds min(cruise, ceiling)
        mcp.initializeForAirborneFlight(-1, appCeiling, cruise, 0, 280);
        t.is(mcp.altitude, expected, `cruise ${cruise} -> expected ${expected}`);
        t.is(mcp.altitudeMode, MCP_MODE.ALTITUDE.HOLD);

        // With STAR constraint (3000 ft), complies with STAR constraint in VNAV
        const mcpStar = new ModeController();
        mcpStar.initializeForAirborneFlight(3000, appCeiling, cruise, 0, 280);
        t.is(mcpStar.altitude, Math.min(3000, expected));
        t.is(mcpStar.altitudeMode, MCP_MODE.ALTITUDE.VNAV);
    });
});

ava('multi-airport and sectorised airspace resolve independent approach ceilings and floors', (t) => {
    const ymml = makeMockAirport({ icao: 'ymml', ceiling: 19000, floor: 2000 });
    const ymav = makeMockAirport({ icao: 'ymav', ceiling: 10000, floor: 1500 });
    const custom = makeMockAirport({ icao: 'yxxx', ceiling: 14500, floor: 2500 });

    t.is(resolveApproachCeiling(ymml), 19000);
    t.is(resolveApproachCeiling(ymav), 10000);
    t.is(resolveApproachCeiling(custom), 14500);

    // Sectorised airspace: shelf A (west, ceiling 19000) vs shelf B (east, ceiling 10000)
    const sectorised = makeMockAirport({
        icao: 'ymml',
        ceiling: 19000,
        floor: 2000,
        shelves: [
            {
                name: 'YMML TMA WEST',
                type: 'TMA',
                airspace_class: 'C',
                floor: 2000,
                ceiling: 19000,
                source: 'imported',
                isPointInside2D: (pos) => pos[1] < 0
            },
            {
                name: 'YMML TMA EAST',
                type: 'TMA',
                airspace_class: 'C',
                floor: 3500,
                ceiling: 10000,
                source: 'imported',
                isPointInside2D: (pos) => pos[1] >= 0
            }
        ]
    });

    t.is(resolveApproachCeiling(sectorised, { relativePosition: [0, -10] }), 19000);
    t.is(resolveApproachCeiling(sectorised, { relativePosition: [0, 10] }), 10000);
    t.is(resolveApproachFloor(sectorised, { relativePosition: [0, -10] }), 2000);
    t.is(resolveApproachFloor(sectorised, { relativePosition: [0, 10] }), 3500);
});

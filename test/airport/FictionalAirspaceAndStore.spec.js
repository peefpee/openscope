import ava from 'ava';
import {
    buildDefaultFictionalAirspace,
    validateAirspaceConfiguration,
    isPolygonSelfIntersecting
} from '../../src/assets/scripts/client/airport/FictionalAirspace';
import SectorConfigurationStore, {
    CONFIG_SCHEMA_VERSION,
    migrateStorePayload
} from '../../src/assets/scripts/client/session/SectorConfigurationStore';
import { DELEGATION_MODE } from '../../src/assets/scripts/client/constants/controllerConstants';

ava.beforeEach(() => {
    delete localStorage['openscope.fictionalAirspaceConfigs.v1'];
    delete localStorage['openscope.sectorConfigs.v1'];
});

ava('buildDefaultFictionalAirspace creates valid fictional CTR and TMA defaults', (t) => {
    const cfg = buildDefaultFictionalAirspace({ icao: 'ybna', position: [-28.8339, 153.5625] });
    t.true(cfg.fictional);
    t.is(cfg.volumes.length, 2);
    t.is(cfg.volumes[0].type, 'CTR');
    t.is(cfg.volumes[0].radiusNm, 10);
    t.is(cfg.volumes[1].type, 'TMA');
    t.is(cfg.volumes[1].airspace_class, 'C');

    const validation = validateAirspaceConfiguration(cfg);
    t.true(validation.valid);
    t.is(validation.errors.length, 0);
});

ava('validateAirspaceConfiguration rejects invalid polygons, altitude ranges, radii, and missing ground frequency', (t) => {
    // Self-intersecting bowtie polygon
    t.true(isPolygonSelfIntersecting([[0, 0], [1, 1], [1, 0], [0, 1]]));
    t.false(isPolygonSelfIntersecting([[0, 0], [0, 1], [1, 1], [1, 0]]));

    const invalid = {
        airportIcao: 'YBNA',
        delegationMode: DELEGATION_MODE.DELEGATED_TOWER,
        groundFrequency: '',
        volumes: [
            {
                volumeId: 'v1',
                name: 'Bad Circle',
                type: 'CTR',
                airspace_class: 'C',
                geometryType: 'circle',
                centerGps: [-28.8, 153.5],
                radiusNm: -5,
                floor: 5000,
                ceiling: 2000,
                lowerRef: 'AMSL',
                upperRef: 'AMSL'
            },
            {
                volumeId: 'v2',
                name: 'Bad Poly',
                type: 'TMA',
                airspace_class: 'C',
                geometryType: 'polygon',
                poly: [[0, 0], [1, 1], [1, 0], [0, 1]],
                floor: 2000,
                ceiling: 10000,
                lowerRef: 'AMSL',
                upperRef: 'AMSL'
            }
        ]
    };

    const res = validateAirspaceConfiguration(invalid, { publishedVolumes: [{ volumeId: 'pub-1' }] });
    t.false(res.valid);
    t.true(res.errors.some((e) => e.includes('Ground frequency')));
    t.true(res.errors.some((e) => e.includes('radius')));
    t.true(res.errors.some((e) => e.includes('lower limit')));
    t.true(res.errors.some((e) => e.includes('self-intersect')));
    t.true(res.warnings.length > 0);
});

ava('SectorConfigurationStore supports save, edit, rename, duplicate, delete, and schema migration', (t) => {
    const cfg = buildDefaultFictionalAirspace({ icao: 'ybna', position: [-28.8339, 153.5625] });
    const saved = SectorConfigurationStore.saveAirspaceConfig(cfg);
    t.truthy(saved.id);
    t.is(saved.schemaVersion, CONFIG_SCHEMA_VERSION);

    // Rename & duplicate
    const renamed = SectorConfigurationStore.renameAirspaceConfig(saved.id, 'Ballina Custom');
    t.is(renamed.name, 'Ballina Custom');
    const dup = SectorConfigurationStore.duplicateAirspaceConfig(saved.id, 'Ballina Copy');
    t.not(dup.id, saved.id);
    t.is(SectorConfigurationStore.listAirspaceConfigs('ybna').length, 2);

    // Multi-airport sector config
    const sector = SectorConfigurationStore.saveSectorConfig({
        name: 'Northern Rivers Sector',
        primaryIcao: 'YBNA',
        airports: ['YBNA', 'YLIS'],
        fictional: true
    });
    t.is(SectorConfigurationStore.getSectorConfig(sector.id).airports.length, 2);

    // Delete
    t.true(SectorConfigurationStore.deleteAirspaceConfig(dup.id));
    t.is(SectorConfigurationStore.listAirspaceConfigs('ybna').length, 1);

    // Migration from legacy array payload
    const migrated = migrateStorePayload([{ id: 'old-1', airportIcao: 'YBNA' }]);
    t.is(migrated.version, CONFIG_SCHEMA_VERSION);
    t.is(migrated.items[0].schemaVersion, CONFIG_SCHEMA_VERSION);
});

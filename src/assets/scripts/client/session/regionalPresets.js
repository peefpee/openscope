/**
 * Data-driven regional sector presets for multi-airport gameplay.
 * Presets that combine airports or controller responsibilities differently from
 * real-world Airservices Australia sectorisation are explicitly labeled `fictional: true`.
 *
 * @module regionalPresets
 */

export const REGIONAL_SECTOR_PRESETS = Object.freeze([
    {
        id: 'sydney-basin',
        name: 'Sydney Basin (Gameplay Sector)',
        region: 'NSW',
        primaryIcao: 'YSSY',
        airports: ['YSSY', 'YSBK', 'YSCN'],
        fictional: true,
        description: 'Combined Sydney (YSSY), Bankstown (YSBK) and Camden (YSCN) basin gameplay sector.'
    },
    {
        id: 'melbourne-basin',
        name: 'Melbourne Basin (Gameplay Sector)',
        region: 'VIC',
        primaryIcao: 'YMML',
        airports: ['YMML', 'YMEN', 'YMMB', 'YMAV'],
        fictional: true,
        description: 'Combined Melbourne (YMML), Essendon (YMEN), Moorabbin (YMMB) and Avalon (YMAV) gameplay sector.'
    },
    {
        id: 'brisbane-basin',
        name: 'Brisbane Basin (Gameplay Sector)',
        region: 'QLD',
        primaryIcao: 'YBBN',
        airports: ['YBBN', 'YBAF', 'YRED'],
        fictional: true,
        description: 'Combined Brisbane (YBBN), Archerfield (YBAF) and Redcliffe (YRED) gameplay sector.'
    }
]);

/**
 * Return all registered regional presets, optionally annotated with availability
 * against the current airport catalogue.
 *
 * @function getRegionalPresets
 * @param {Array<object>} [catalogue=[]]
 * @return {Array<object>}
 */
export function getRegionalPresets(catalogue = []) {
    const knownIcaos = new Set(
        (catalogue || []).map((entry) => String(entry.icao || '').trim().toUpperCase())
    );

    return REGIONAL_SECTOR_PRESETS.map((preset) => {
        const availableAirports = preset.airports.filter((icao) => knownIcaos.size === 0 || knownIcaos.has(icao));
        return {
            ...preset,
            availableAirports,
            missingAirports: preset.airports.filter((icao) => knownIcaos.size > 0 && !knownIcaos.has(icao))
        };
    });
}

/**
 * Find a regional preset by ID.
 *
 * @function getRegionalPresetById
 * @param {string} id
 * @return {object|null}
 */
export function getRegionalPresetById(id) {
    return REGIONAL_SECTOR_PRESETS.find((preset) => preset.id === id) || null;
}

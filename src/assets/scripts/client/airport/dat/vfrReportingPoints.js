import navData from './NavDataCache';
import { resolveWaypoints } from './buildDatScope';

export default function vfrReportingPoints(airport) {
    const fixFile = navData.records.get('fixes');
    if (!airport.data.vfrWaypoints && fixFile && airport._vfrFixFile !== fixFile) {
        const runways = new Map([['origin', { position: airport.positionModel.gps }]]);
        airport._vfrReports = resolveWaypoints({ runways, procedures: {}, icao: airport.icao.toUpperCase() }, fixFile.text).vfrWaypoints;
        airport._vfrFixFile = fixFile;
    }
    return airport.data.vfrWaypoints || airport._vfrReports || [];
}

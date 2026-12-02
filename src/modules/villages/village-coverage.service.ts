import { NotFoundError } from '../../shared/errors.js';
import { villageCoverageRepository, type CoverageRow, type CoverageSection, type VillageCoverageRepository } from './village-coverage.repository.js';

export type Availability = 'PRESENT' | 'PARTIAL' | 'MISSING';
export interface SectionCoverage {
  total: number;
  verification: { pending: number; verified: number; rejected: number };
  sources: { active: number; unassigned: number; unavailable: number };
  years: { applicable: boolean; earliest: number | null; latest: number | null };
}
export interface PopulationCoverage extends SectionCoverage {
  preferred: number; alternatives: number; distinctYears: number; estimates: number; needsReview: number;
}
export interface CoverageFlag { code: string; target: string; explanation: string }
export interface VillageCoverage {
  villageId: string; policyVersion: '1.0'; generatedAt: string;
  fields: { nameAr: Availability; nameEn: Availability; coordinates: Availability; locationDescription: Availability; historicalOverview: Availability; elevationM: Availability; areaDunums: Availability };
  sections: { population: PopulationCoverage; historicalEvents: SectionCoverage; landmarks: SectionCoverage; heritage: SectionCoverage; economy: SectionCoverage; facilities: SectionCoverage };
  flags: CoverageFlag[];
}

function count(value: bigint): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Coverage count exceeds JSON safe integer range');
  return Number(value);
}
function section(row: CoverageRow): SectionCoverage {
  const total = count(row.total);
  const verification = { pending: count(row.pending), verified: count(row.verified), rejected: count(row.rejected) };
  const sources = { active: count(row.active_source), unassigned: count(row.no_source), unavailable: count(row.unavailable_source) };
  if (verification.pending + verification.verified + verification.rejected !== total || sources.active + sources.unassigned + sources.unavailable !== total) throw new Error('Invalid coverage aggregate');
  return { total, verification, sources, years: { applicable: row.section !== 'landmarks' && row.section !== 'heritage', earliest: row.earliest_year, latest: row.latest_year } };
}
const present = (value: string | null): Availability => value?.trim() ? 'PRESENT' : 'MISSING';
const booleanAvailability = (value: boolean): Availability => value ? 'PRESENT' : 'MISSING';

export class VillageCoverageService {
  constructor(private readonly repository: VillageCoverageRepository = villageCoverageRepository) {}
  async get(id: string): Promise<VillageCoverage> {
    const rows = await this.repository.aggregate(id);
    if (!rows.length) throw new NotFoundError('Village not found');
    const keys: CoverageSection[] = ['population', 'historicalEvents', 'landmarks', 'heritage', 'economy', 'facilities'];
    const map = new Map(rows.map(row => [row.section, row]));
    if (rows.length !== keys.length || map.size !== keys.length || keys.some(key => !map.has(key))) throw new Error('Invalid coverage aggregate');
    const row = map.get('population')!;
    const fields: VillageCoverage['fields'] = {
      nameAr: present(row.name_ar), nameEn: present(row.name_en),
      coordinates: row.latitude_present && row.longitude_present ? 'PRESENT' : row.latitude_present || row.longitude_present ? 'PARTIAL' : 'MISSING',
      locationDescription: present(row.location_description), historicalOverview: present(row.historical_overview),
      elevationM: booleanAvailability(row.elevation_present), areaDunums: booleanAvailability(row.area_present),
    };
    const population: PopulationCoverage = { ...section(row), preferred: count(row.preferred), alternatives: count(row.alternatives), distinctYears: count(row.distinct_years), estimates: count(row.estimates), needsReview: count(row.needs_review) };
    if (population.preferred + population.alternatives !== population.total) throw new Error('Invalid population coverage aggregate');
    const sections: VillageCoverage['sections'] = { population, historicalEvents: section(map.get('historicalEvents')!), landmarks: section(map.get('landmarks')!), heritage: section(map.get('heritage')!), economy: section(map.get('economy')!), facilities: section(map.get('facilities')!) };
    const flags: CoverageFlag[] = [];
    const add = (code: string, target: string, explanation: string) => flags.push({ code, target, explanation });
    if (fields.coordinates !== 'PRESENT') add(`COORDINATES_${fields.coordinates}`, 'coordinates', 'Village coordinates are incomplete or absent.');
    if (fields.locationDescription === 'MISSING') add('LOCATION_DESCRIPTION_MISSING', 'locationDescription', 'No location description is recorded.');
    if (fields.historicalOverview === 'MISSING') add('HISTORICAL_OVERVIEW_MISSING', 'historicalOverview', 'No historical overview is recorded.');
    const emptyCodes: Record<CoverageSection, string> = { population: 'NO_POPULATION_RECORDS', historicalEvents: 'NO_HISTORICAL_EVENTS_RECORDED', landmarks: 'NO_LANDMARKS_RECORDED', heritage: 'NO_HERITAGE_RECORDS', economy: 'NO_ECONOMY_RECORDS', facilities: 'NO_FACILITIES_RECORDED' };
    for (const key of keys) {
      const value = sections[key];
      if (!value.total) add(emptyCodes[key], key, 'No active entries are recorded for this section.');
      if (value.verification.pending + value.verification.rejected > 0) add('UNVERIFIED_RECORDS_PRESENT', key, 'Some recorded entries are pending or rejected.');
      if (value.sources.unassigned > 0) add('RECORDS_WITHOUT_SOURCES', key, 'Some recorded entries have no assigned source.');
      if (value.sources.unavailable > 0) add('UNAVAILABLE_SOURCE_REFERENCES', key, 'Some recorded entries refer to an unavailable source.');
    }
    return { villageId: id, policyVersion: '1.0', generatedAt: new Date().toISOString(), fields, sections, flags };
  }
}
export const villageCoverageService = new VillageCoverageService();

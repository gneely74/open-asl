import { scenarioRuleset, type ScenarioDef, type ScenarioRuleset } from '@asl/rules';
import { COUNTERS } from './counters';
import { ALL_SCENARIOS, isPlayable, scenarioName, scenarioNumber } from './catalog';
import { productById } from './products';

export type TheaterId = 'eto' | 'pto' | 'dto' | 'korea';

export interface ScenarioCatalogEntry {
  id: string;
  rulesetId: ScenarioRuleset;
  theater: TheaterId;
  theaterName: string;
  region: string;
  area: string;
  latitude: number;
  longitude: number;
  dateISO: string | null;
  year: number | null;
  month: number;
  number: string;
  name: string;
  title: string;
  place: string;
  product: string;
  productName: string;
  designer: string;
  playable: boolean;
  turns: number;
  halfFinalTurn: boolean;
  nations: string[];
  vehicles: string[];
  guns: string[];
  unitClasses: string[];
  unitCount: number;
  searchText: string;
}

interface PlaceGeo {
  match: string;
  region: string;
  area: string;
  latitude: number;
  longitude: number;
  /** The atlas theater the pin belongs to; the European Theater unless said otherwise. */
  theater?: TheaterId;
}

const THEATER_NAMES: Record<TheaterId, string> = {
  eto: 'European Theater of Operations',
  pto: 'Pacific Theater of Operations',
  dto: 'Desert Theater of Operations',
  korea: 'Korean War',
};

/**
 * Reviewed scenario-card datelines. These are deliberately separate from engine definitions:
 * geography is catalogue presentation data and must not change a recording's ruleset hash.
 */
const ETO_PLACES: PlaceGeo[] = [
  { match: 'Vierville', region: 'Western Europe', area: 'Normandy', latitude: 49.358, longitude: -1.247 },
  { match: 'Chef-du-Pont', region: 'Western Europe', area: 'Normandy', latitude: 49.384, longitude: -1.343 },
  { match: 'Carentan', region: 'Western Europe', area: 'Normandy', latitude: 49.303, longitude: -1.248 },
  // Amfréville (Calvados), on the ridge east of the Orne by Ranville and Bréville: not the Amfreville of the Cotentin.
  { match: 'Amfréville', region: 'Western Europe', area: 'Normandy', latitude: 49.249, longitude: -0.231 },
  { match: 'Putot', region: 'Western Europe', area: 'Normandy', latitude: 49.212, longitude: -0.547 },
  { match: 'Colleville', region: 'Western Europe', area: 'Normandy', latitude: 49.347, longitude: -0.843 },
  { match: 'Plouzane', region: 'Western Europe', area: 'Brittany', latitude: 48.383, longitude: -4.616 },
  { match: 'Pointe de Corsen', region: 'Western Europe', area: 'Brittany', latitude: 48.414, longitude: -4.796 },
  { match: 'Le Muy', region: 'Western Europe', area: 'Provence', latitude: 43.473, longitude: 6.566 },
  { match: 'Baerendorf', region: 'Western Europe', area: 'Alsace', latitude: 48.832, longitude: 7.088 },
  { match: 'Aachen', region: 'Western Europe', area: 'Rhineland', latitude: 50.776, longitude: 6.083 },
  { match: 'Bleialf', region: 'Western Europe', area: 'Eifel', latitude: 50.239, longitude: 6.286 },
  { match: 'Baruth', region: 'Western Europe', area: 'Brandenburg', latitude: 52.052, longitude: 13.503 },
  { match: 'Apweiler', region: 'Western Europe', area: 'Rhineland', latitude: 50.96, longitude: 6.1 },
  { match: 'Foy, Belgium', region: 'Western Europe', area: 'Ardennes', latitude: 50.031, longitude: 5.734 },
  { match: 'Hosingen', region: 'Western Europe', area: 'Ardennes', latitude: 50.012, longitude: 6.091 },
  { match: 'Skyline Drive', region: 'Western Europe', area: 'Luxembourg', latitude: 49.99, longitude: 6.1 },
  { match: 'Oosterbeek', region: 'Western Europe', area: 'The Netherlands', latitude: 51.986, longitude: 5.845 },
  { match: 'Zon, Holland', region: 'Western Europe', area: 'The Netherlands', latitude: 51.511, longitude: 5.494 },
  { match: 'Scherpenzeel', region: 'Western Europe', area: 'The Netherlands', latitude: 52.08, longitude: 5.489 },
  { match: 'Arnhem', region: 'Western Europe', area: 'The Netherlands', latitude: 51.985, longitude: 5.898 },
  { match: 'Nuenen', region: 'Western Europe', area: 'The Netherlands', latitude: 51.47, longitude: 5.552 },
  { match: 'Calais', region: 'Western Europe', area: 'France', latitude: 50.951, longitude: 1.858 },
  { match: 'Villers-Bocage', region: 'Western Europe', area: 'Normandy', latitude: 49.079, longitude: -0.656 },
  { match: 'Chef-du-Pont', region: 'Western Europe', area: 'Normandy', latitude: 49.386, longitude: -1.345 },
  { match: 'Pouppeville', region: 'Western Europe', area: 'Normandy', latitude: 49.393, longitude: -1.198 },
  { match: 'Buchholz', region: 'Western Europe', area: 'Ardennes', latitude: 50.36, longitude: 6.38 },
  { match: 'Bitche', region: 'Western Europe', area: 'Alsace-Lorraine', latitude: 49.05, longitude: 7.43 },
  { match: 'Aachen', region: 'Western Europe', area: 'Germany', latitude: 50.775, longitude: 6.083 },
  { match: 'Berlin', region: 'Eastern Front', area: 'Germany', latitude: 52.52, longitude: 13.405 },
  { match: 'Zhabinki', region: 'Eastern Front', area: 'Byelorussia', latitude: 52.198, longitude: 24.012 },
  { match: 'Piepsk', region: 'Eastern Front', area: 'Russia', latitude: 58.95, longitude: 31.25 },
  { match: 'Minsk', region: 'Eastern Front', area: 'Byelorussia', latitude: 53.9, longitude: 27.56 },
  { match: 'Leningrad', region: 'Eastern Front', area: 'Leningrad', latitude: 59.7, longitude: 30.35 },
  { match: 'Buchach', region: 'Eastern Front', area: 'Ukraine', latitude: 49.06, longitude: 25.39 },
  { match: 'Velikiye Luki', region: 'Eastern Front', area: 'Russia', latitude: 56.34, longitude: 30.54 },
  { match: 'Lepel', region: 'Eastern Front', area: 'Byelorussia', latitude: 54.88, longitude: 28.7 },
  { match: 'Shklov', region: 'Eastern Front', area: 'Byelorussia', latitude: 54.2, longitude: 30.29 },
  { match: 'Staritsa', region: 'Eastern Front', area: 'Moscow', latitude: 56.51, longitude: 34.93 },
  { match: 'Salerno', region: 'Mediterranean', area: 'Italy', latitude: 40.71, longitude: 14.68 },
  { match: 'Stalingrad', region: 'Eastern Front', area: 'Stalingrad', latitude: 48.708, longitude: 44.514 },
  { match: 'Terijoki', region: 'Eastern Front', area: 'Karelia', latitude: 60.197, longitude: 29.702 },
  { match: 'Warsaw', region: 'Eastern Front', area: 'Poland', latitude: 52.23, longitude: 21.012 },
  { match: 'Brest-Litovsk', region: 'Eastern Front', area: 'Byelorussia', latitude: 52.083, longitude: 23.655 },
  { match: 'Red Barricades', region: 'Eastern Front', area: 'Stalingrad', latitude: 48.78, longitude: 44.55 },
  { match: 'Istra', region: 'Eastern Front', area: 'Moscow', latitude: 55.914, longitude: 36.86 },
  { match: 'Borisovka', region: 'Eastern Front', area: 'Belgorod', latitude: 50.601, longitude: 36.016 },
  { match: 'Krupki', region: 'Eastern Front', area: 'Byelorussia', latitude: 54.317, longitude: 29.137 },
  { match: 'North of Kaunas', region: 'Eastern Front', area: 'Lithuania', latitude: 55.15, longitude: 23.9 },
  { match: 'Vyazivok', region: 'Eastern Front', area: 'Ukraine', latitude: 49.1, longitude: 32.6 },
  { match: 'Slobodka', region: 'Eastern Front', area: 'Russia', latitude: 54.65, longitude: 32.05 },
  { match: 'Puspokladany', region: 'Eastern Front', area: 'Hungary', latitude: 47.318, longitude: 21.116 },
  { match: 'Avola', region: 'Mediterranean', area: 'Sicily', latitude: 36.909, longitude: 15.135 },
  { match: 'Biscari Station', region: 'Mediterranean', area: 'Sicily', latitude: 37.156, longitude: 14.445 },
  { match: 'Station San Oliva', region: 'Mediterranean', area: 'Sicily', latitude: 37.15, longitude: 14.5 },
  { match: 'Niscemi', region: 'Mediterranean', area: 'Sicily', latitude: 37.146, longitude: 14.386 },
  { match: 'Porto Ferraio', region: 'Mediterranean', area: 'Elba', latitude: 42.813, longitude: 10.316 },
  { match: 'Radicofani', region: 'Mediterranean', area: 'Italy', latitude: 42.897, longitude: 11.768 },
  { match: 'Ile d’Elbe', region: 'Mediterranean', area: 'Elba', latitude: 42.78, longitude: 10.28 },
  { match: 'Sarandoporo', region: 'Mediterranean', area: 'Greece', latitude: 40.05, longitude: 22.05 },
  { match: 'Korinthos', region: 'Mediterranean', area: 'Greece', latitude: 37.94, longitude: 22.932 },
  { match: 'Galatas', region: 'Mediterranean', area: 'Crete', latitude: 35.499, longitude: 23.963 },
  { match: 'Marciana Marina', region: 'Mediterranean', area: 'Elba', latitude: 42.806, longitude: 10.198 },
  { match: "Pont l'Abbé", region: "Western Europe", area: "Normandy", latitude: 49.367, longitude: -1.417 },
  { match: "Ste. Mère-Église", region: "Western Europe", area: "Normandy", latitude: 49.409, longitude: -1.318 },
  { match: "La Fière", region: "Western Europe", area: "Normandy", latitude: 49.403, longitude: -1.366 },
  { match: "Foucarville", region: "Western Europe", area: "Normandy", latitude: 49.442, longitude: -1.258 },
  { match: "St. Côme-du-Mont", region: "Western Europe", area: "Normandy", latitude: 49.336, longitude: -1.273 },
  { match: "St. Come-du-Mont", region: "Western Europe", area: "Normandy", latitude: 49.336, longitude: -1.273 },
  { match: "Neuville-au-Plain", region: "Western Europe", area: "Normandy", latitude: 49.431, longitude: -1.331 },
  { match: "Cambes", region: "Western Europe", area: "Normandy", latitude: 49.232, longitude: -0.386 },
  { match: "Caumont L'Evente", region: "Western Europe", area: "Normandy", latitude: 49.091, longitude: -0.805 },
  { match: "Ducy-Sainte-Marguerite", region: "Western Europe", area: "Normandy", latitude: 49.226, longitude: -0.61 },
  { match: "Falaise", region: "Western Europe", area: "Normandy", latitude: 48.897, longitude: -0.196 },
  { match: "Forêt de Mont Castre", region: "Western Europe", area: "Normandy", latitude: 49.286, longitude: -1.484 },
  { match: "La Goucherie", region: "Western Europe", area: "Normandy", latitude: 49.226, longitude: -1.14 },
  { match: "L’Abbaye Blanche", region: "Western Europe", area: "Normandy", latitude: 48.66, longitude: -0.946 },
  { match: "Mortain", region: "Western Europe", area: "Normandy", latitude: 48.647, longitude: -0.941 },
  { match: "Cauquigny", region: "Western Europe", area: "Normandy", latitude: 49.402, longitude: -1.378 },
  { match: "Courseulles-sur-Mer", region: "Western Europe", area: "Normandy", latitude: 49.332, longitude: -0.458 },
  { match: "Hiesville", region: "Western Europe", area: "Normandy", latitude: 49.373, longitude: -1.256 },
  { match: "Saint-Jean-de-Daye", region: "Western Europe", area: "Normandy", latitude: 49.229, longitude: -1.137 },
  { match: "Cheveux-sur-Chien", region: "Western Europe", area: "Normandy", latitude: 49.08, longitude: -0.55 },
  { match: "Between Nouans and René", region: "Western Europe", area: "France", latitude: 48.239, longitude: 0.233 },
  { match: "Aessan", region: "Western Europe", area: "Luxembourg", latitude: 49.75, longitude: 5.85 },
  { match: "Beaurains", region: "Western Europe", area: "France", latitude: 50.264, longitude: 2.789 },
  { match: "Boulogne", region: "Western Europe", area: "France", latitude: 50.726, longitude: 1.613 },
  { match: "Bouvellemont", region: "Western Europe", area: "France", latitude: 49.585, longitude: 4.588 },
  { match: "Cannes", region: "Western Europe", area: "Provence", latitude: 43.553, longitude: 7.017 },
  { match: "Cornimont", region: "Western Europe", area: "Vosges", latitude: 47.963, longitude: 6.84 },
  { match: "Cressensac", region: "Western Europe", area: "France", latitude: 45.019, longitude: 1.517 },
  { match: "Dardennes", region: "Western Europe", area: "Provence", latitude: 43.157, longitude: 5.932 },
  { match: "Denee, France", region: "Western Europe", area: "Belgium", latitude: 50.312, longitude: 4.749 },
  { match: "Filistrof", region: "Western Europe", area: "Lorraine", latitude: 49.322, longitude: 6.533 },
  { match: "Gerimont", region: "Western Europe", area: "Ardennes", latitude: 50.03, longitude: 5.6 },
  { match: "Gros Rederching", region: "Western Europe", area: "Lorraine", latitude: 49.067, longitude: 7.219 },
  { match: "Hangest", region: "Western Europe", area: "France", latitude: 49.98, longitude: 2.067 },
  { match: "Hennebont", region: "Western Europe", area: "Brittany", latitude: 47.805, longitude: -3.279 },
  { match: "Hyeres", region: "Western Europe", area: "Provence", latitude: 43.12, longitude: 6.129 },
  { match: "Kaltenhouse", region: "Western Europe", area: "Alsace", latitude: 48.791, longitude: 7.832 },
  { match: "Kurtzenhouse", region: "Western Europe", area: "Alsace", latitude: 48.742, longitude: 7.804 },
  { match: "Le Catelet", region: "Western Europe", area: "France", latitude: 50.003, longitude: 3.244 },
  { match: "Les Sept-Planètes", region: "Western Europe", area: "France", latitude: 50.96, longitude: 2.43 },
  { match: "Chehery", region: "Western Europe", area: "France", latitude: 49.65, longitude: 4.88 },
  { match: "Condé-Folie", region: "Western Europe", area: "France", latitude: 50.011, longitude: 2.018 },
  { match: "On the Meuse, France", region: "Western Europe", area: "France", latitude: 49.7, longitude: 4.94 },
  { match: "Plateau Glieres", region: "Western Europe", area: "France", latitude: 45.967, longitude: 6.333 },
  { match: "Saumur", region: "Western Europe", area: "France", latitude: 47.26, longitude: -0.077 },
  { match: "Singling", region: "Western Europe", area: "Lorraine", latitude: 49.071, longitude: 7.224 },
  { match: "Stonne", region: "Western Europe", area: "France", latitude: 49.551, longitude: 4.926 },
  { match: "Toulon", region: "Western Europe", area: "Provence", latitude: 43.124, longitude: 5.928 },
  { match: "Tulle", region: "Western Europe", area: "France", latitude: 45.268, longitude: 1.772 },
  { match: "Varengeville", region: "Western Europe", area: "Normandy", latitude: 49.908, longitude: 0.985 },
  { match: "Villers-sur-Mareuil", region: "Western Europe", area: "France", latitude: 50.072, longitude: 1.842 },
  { match: "Briedgen", region: "Western Europe", area: "Belgium", latitude: 50.858, longitude: 5.657 },
  { match: "Champs, Belgium", region: "Western Europe", area: "Ardennes", latitude: 50.036, longitude: 5.664 },
  { match: "Wiltz", region: "Western Europe", area: "Ardennes", latitude: 49.969, longitude: 5.932 },
  { match: "Hofen, Belgium", region: "Western Europe", area: "Ardennes", latitude: 50.525, longitude: 6.225 },
  { match: "Houx, Belgium", region: "Western Europe", area: "Belgium", latitude: 50.301, longitude: 4.897 },
  { match: "Jansbach Creek", region: "Western Europe", area: "Ardennes", latitude: 50.43, longitude: 6.32 },
  { match: "Jauche, Belgium", region: "Western Europe", area: "Belgium", latitude: 50.683, longitude: 4.95 },
  { match: "Longchamps, Belgium", region: "Western Europe", area: "Ardennes", latitude: 50.056, longitude: 5.689 },
  { match: "Mont-le-Ban", region: "Western Europe", area: "Ardennes", latitude: 50.193, longitude: 5.87 },
  { match: "Trois Ponts", region: "Western Europe", area: "Ardennes", latitude: 50.371, longitude: 5.87 },
  { match: "Wardin", region: "Western Europe", area: "Ardennes", latitude: 49.992, longitude: 5.788 },
  { match: "Warnach", region: "Western Europe", area: "Ardennes", latitude: 49.873, longitude: 5.71 },
  { match: "Witry", region: "Western Europe", area: "Ardennes", latitude: 49.856, longitude: 5.611 },
  { match: "Wulmerson", region: "Western Europe", area: "Belgium", latitude: 50.793, longitude: 5.012 },
  { match: "Coevorden", region: "Western Europe", area: "The Netherlands", latitude: 52.661, longitude: 6.74 },
  { match: "Gennap", region: "Western Europe", area: "The Netherlands", latitude: 51.696, longitude: 5.973 },
  { match: "Aalst, Holland", region: "Western Europe", area: "The Netherlands", latitude: 51.396, longitude: 5.479 },
  { match: "Nijmegen", region: "Western Europe", area: "The Netherlands", latitude: 51.843, longitude: 5.853 },
  { match: "Veghel", region: "Western Europe", area: "The Netherlands", latitude: 51.617, longitude: 5.548 },
  { match: "Schijndel", region: "Western Europe", area: "The Netherlands", latitude: 51.619, longitude: 5.436 },
  { match: "Dreil, Holland", region: "Western Europe", area: "The Netherlands", latitude: 51.961, longitude: 5.814 },
  { match: "St. Joost, Holland", region: "Western Europe", area: "The Netherlands", latitude: 51.119, longitude: 5.902 },
  { match: "Bardenberg", region: "Western Europe", area: "Rhineland", latitude: 50.824, longitude: 6.135 },
  { match: "Bergen, Germany", region: "Western Europe", area: "Germany", latitude: 52.81, longitude: 9.961 },
  { match: "Broich, Germany", region: "Western Europe", area: "Rhineland", latitude: 50.903, longitude: 6.327 },
  { match: "Frenzenberg", region: "Western Europe", area: "Rhineland", latitude: 50.834, longitude: 6.357 },
  { match: "Hitdorf", region: "Western Europe", area: "Rhineland", latitude: 51.066, longitude: 6.917 },
  { match: "Aschaffenburg", region: "Western Europe", area: "Germany", latitude: 49.974, longitude: 9.158 },
  { match: "Cologne, Germany", region: "Western Europe", area: "Rhineland", latitude: 50.938, longitude: 6.96 },
  { match: "Hamminkeln", region: "Western Europe", area: "Rhineland", latitude: 51.732, longitude: 6.591 },
  { match: "St. Goar", region: "Western Europe", area: "Rhineland", latitude: 50.151, longitude: 7.714 },
  { match: "Tripsrath", region: "Western Europe", area: "Rhineland", latitude: 50.971, longitude: 6.085 },
  { match: "Uttfeld", region: "Western Europe", area: "Eifel", latitude: 50.123, longitude: 6.238 },
  { match: "Wistedt, Germany", region: "Western Europe", area: "Germany", latitude: 53.266, longitude: 9.687 },
  { match: "Copenhagen, Denmark", region: "Western Europe", area: "Denmark", latitude: 55.676, longitude: 12.568 },
  { match: "Haderslev, Denmark", region: "Western Europe", area: "Denmark", latitude: 55.253, longitude: 9.489 },
  { match: "Elvegardsmoen", region: "Western Europe", area: "Norway", latitude: 68.553, longitude: 17.618 },
  { match: "Hamar-Elverum", region: "Western Europe", area: "Norway", latitude: 60.83, longitude: 11.31 },
  { match: "Balberkamp", region: "Western Europe", area: "Norway", latitude: 61.15, longitude: 10.43 },
  { match: "Dombaas", region: "Western Europe", area: "Norway", latitude: 62.076, longitude: 9.128 },
  { match: "Orneset Beachhead", region: "Western Europe", area: "Norway", latitude: 68.45, longitude: 17.5 },
  { match: "Jadraque, Spain", region: "Mediterranean", area: "Spain", latitude: 40.927, longitude: -2.923 },
  { match: "Brihuega, Spain", region: "Mediterranean", area: "Spain", latitude: 40.761, longitude: -2.869 },
  { match: "Artemki", region: "Eastern Front", area: "Moscow", latitude: 55.52, longitude: 35.82 },
  { match: "Burzevo", region: "Eastern Front", area: "Moscow", latitude: 55.6, longitude: 37.35 },
  { match: "Chernichivo", region: "Eastern Front", area: "Leningrad", latitude: 59.7, longitude: 30.68 },
  { match: "Demyansk Pocket", region: "Eastern Front", area: "Russia", latitude: 57.643, longitude: 32.467 },
  { match: "Gomel", region: "Eastern Front", area: "Byelorussia", latitude: 52.441, longitude: 30.988 },
  { match: "Grigorievka", region: "Eastern Front", area: "Ukraine", latitude: 46.605, longitude: 31.015 },
  { match: "Ischbuchenskiy", region: "Eastern Front", area: "Stalingrad", latitude: 49.57, longitude: 42.39 },
  { match: "Konduja", region: "Eastern Front", area: "Leningrad", latitude: 59.45, longitude: 31.5 },
  { match: "Kursk, Russia", region: "Eastern Front", area: "Kursk", latitude: 51.737, longitude: 36.187 },
  { match: "Lipki, Russia", region: "Eastern Front", area: "Byelorussia", latitude: 54.42, longitude: 29.7 },
  { match: "Lushno", region: "Eastern Front", area: "Russia", latitude: 57.75, longitude: 32.1 },
  { match: "Merefa", region: "Eastern Front", area: "Ukraine", latitude: 49.821, longitude: 36.068 },
  { match: "Borisov, Russia", region: "Eastern Front", area: "Byelorussia", latitude: 54.228, longitude: 28.505 },
  { match: "Dubno, Russia", region: "Eastern Front", area: "Ukraine", latitude: 50.417, longitude: 25.735 },
  { match: "Glebovka, Russia", region: "Eastern Front", area: "Kuban", latitude: 44.68, longitude: 37.65 },
  { match: "Maloarkhangelsk", region: "Eastern Front", area: "Kursk", latitude: 52.401, longitude: 36.503 },
  { match: "Ponyri", region: "Eastern Front", area: "Kursk", latitude: 52.313, longitude: 36.31 },
  { match: "Prokhorovka", region: "Eastern Front", area: "Kursk", latitude: 51.035, longitude: 36.731 },
  { match: "Turia Velyka", region: "Eastern Front", area: "Ukraine", latitude: 51.08, longitude: 24.53 },
  { match: "Sporonyy", region: "Eastern Front", area: "Caucasus", latitude: 47.2, longitude: 40.35 },
  { match: "Panikovo Forest", region: "Eastern Front", area: "Russia", latitude: 58.73, longitude: 29.85 },
  { match: "Rostov, Russia", region: "Eastern Front", area: "Russia", latitude: 47.236, longitude: 39.702 },
  { match: "Cherkassy", region: "Eastern Front", area: "Ukraine", latitude: 49.444, longitude: 32.06 },
  { match: "Nalchik", region: "Eastern Front", area: "Caucasus", latitude: 43.485, longitude: 43.607 },
  { match: "Sowchos 79", region: "Eastern Front", area: "Stalingrad", latitude: 48.55, longitude: 42.9 },
  { match: "Verkhne-Kumsky", region: "Eastern Front", area: "Stalingrad", latitude: 47.921, longitude: 43.394 },
  { match: "West of Gora, Russia", region: "Eastern Front", area: "Russia", latitude: 60.85, longitude: 34.1 },
  { match: "Korosten", region: "Eastern Front", area: "Ukraine", latitude: 50.953, longitude: 28.647 },
  { match: "Along the Kiev Road, Ukraine", region: "Eastern Front", area: "Ukraine", latitude: 50.45, longitude: 29.8 },
  { match: "Balta, USSR", region: "Eastern Front", area: "Ukraine", latitude: 47.937, longitude: 29.62 },
  { match: "Bessarabia", region: "Eastern Front", area: "Bessarabia", latitude: 47.01, longitude: 28.86 },
  { match: "Kerch, Crimea", region: "Eastern Front", area: "Crimea", latitude: 45.357, longitude: 36.468 },
  { match: "Lissjanka", region: "Eastern Front", area: "Ukraine", latitude: 49.253, longitude: 30.827 },
  { match: "Yasnaya Polyana, the Ukraine", region: "Eastern Front", area: "Ukraine", latitude: 48.8, longitude: 36.5 },
  { match: "Baranovichi", region: "Eastern Front", area: "Byelorussia", latitude: 53.133, longitude: 26.017 },
  { match: "Bobruisk", region: "Eastern Front", area: "Byelorussia", latitude: 53.138, longitude: 29.221 },
  { match: "Chernevka", region: "Eastern Front", area: "Byelorussia", latitude: 54.05, longitude: 29.4 },
  { match: "Gorki, Belorussia", region: "Eastern Front", area: "Byelorussia", latitude: 54.286, longitude: 30.986 },
  { match: "Kostriza", region: "Eastern Front", area: "Byelorussia", latitude: 54.35, longitude: 28.65 },
  { match: "Krugloye", region: "Eastern Front", area: "Byelorussia", latitude: 54.25, longitude: 29.797 },
  { match: "Lapitschi", region: "Eastern Front", area: "Byelorussia", latitude: 53.443, longitude: 28.574 },
  { match: "Glovino", region: "Eastern Front", area: "Byelorussia", latitude: 54.2, longitude: 28.55 },
  { match: "Rogachev", region: "Eastern Front", area: "Byelorussia", latitude: 53.091, longitude: 30.049 },
  { match: "Kletsk", region: "Eastern Front", area: "Byelorussia", latitude: 53.063, longitude: 26.632 },
  { match: "Radoskovichi", region: "Eastern Front", area: "Byelorussia", latitude: 54.156, longitude: 27.241 },
  { match: "Slutsk", region: "Eastern Front", area: "Byelorussia", latitude: 53.027, longitude: 27.56 },
  { match: "Titkova", region: "Eastern Front", area: "Byelorussia", latitude: 53.0, longitude: 29.1 },
  { match: "Tolochin", region: "Eastern Front", area: "Byelorussia", latitude: 54.409, longitude: 29.698 },
  { match: "Seirijai", region: "Eastern Front", area: "Lithuania", latitude: 54.233, longitude: 23.817 },
  { match: "Raseiniai", region: "Eastern Front", area: "Lithuania", latitude: 55.382, longitude: 23.123 },
  { match: "Libau", region: "Eastern Front", area: "Latvia", latitude: 56.505, longitude: 21.011 },
  { match: "Liepaja", region: "Eastern Front", area: "Latvia", latitude: 56.505, longitude: 21.011 },
  { match: "Tuckum", region: "Eastern Front", area: "Latvia", latitude: 56.967, longitude: 23.155 },
  { match: "Frische Nehrung", region: "Eastern Front", area: "East Prussia", latitude: 54.4, longitude: 19.5 },
  { match: "Pleine-Plakishkan", region: "Eastern Front", area: "East Prussia", latitude: 55.12, longitude: 22.05 },
  { match: "Breslau, Germany", region: "Eastern Front", area: "Silesia", latitude: 51.108, longitude: 17.039 },
  { match: "Muncheberg", region: "Eastern Front", area: "Brandenburg", latitude: 52.503, longitude: 14.142 },
  { match: "Niesky", region: "Eastern Front", area: "Saxony", latitude: 51.296, longitude: 14.822 },
  { match: "Ziegenhagen", region: "Eastern Front", area: "Pomerania", latitude: 53.39, longitude: 15.42 },
  { match: "Kielce", region: "Eastern Front", area: "Poland", latitude: 50.866, longitude: 20.629 },
  { match: "Mlawa", region: "Eastern Front", area: "Poland", latitude: 53.112, longitude: 20.384 },
  { match: "Wolomin", region: "Eastern Front", area: "Poland", latitude: 52.349, longitude: 21.24 },
  { match: "Kamienna, Poland", region: "Eastern Front", area: "Poland", latitude: 51.11, longitude: 20.87 },
  { match: "Krojanty", region: "Eastern Front", area: "Poland", latitude: 53.729, longitude: 17.638 },
  { match: "Leczyca", region: "Eastern Front", area: "Poland", latitude: 52.059, longitude: 19.198 },
  { match: "Wola Chodkowska", region: "Eastern Front", area: "Poland", latitude: 51.633, longitude: 21.483 },
  { match: "Pabiance", region: "Eastern Front", area: "Poland", latitude: 51.665, longitude: 19.355 },
  { match: "Pabianice", region: "Eastern Front", area: "Poland", latitude: 51.665, longitude: 19.355 },
  { match: "Pilatka", region: "Eastern Front", area: "Poland", latitude: 51.16, longitude: 21.25 },
  { match: "Przemysl", region: "Eastern Front", area: "Poland", latitude: 49.785, longitude: 22.767 },
  { match: "Radzymin", region: "Eastern Front", area: "Poland", latitude: 52.416, longitude: 21.183 },
  { match: "Piotrkow", region: "Eastern Front", area: "Poland", latitude: 51.405, longitude: 19.703 },
  { match: "Central Hungary", region: "Eastern Front", area: "Hungary", latitude: 47.162, longitude: 19.503 },
  { match: "Bicske", region: "Eastern Front", area: "Hungary", latitude: 47.491, longitude: 18.636 },
  { match: "Pest, Hungary", region: "Eastern Front", area: "Hungary", latitude: 47.498, longitude: 19.06 },
  { match: "Vienna, Austria", region: "Eastern Front", area: "Austria", latitude: 48.208, longitude: 16.374 },
  { match: "Aglajavi", region: "Eastern Front", area: "Karelia", latitude: 62.256, longitude: 31.491 },
  { match: "Aittojoki", region: "Eastern Front", area: "Karelia", latitude: 62.35, longitude: 31.55 },
  { match: "Artahuhta", region: "Eastern Front", area: "Karelia", latitude: 60.45, longitude: 29.85 },
  { match: "Kuhmo", region: "Eastern Front", area: "Finland", latitude: 64.128, longitude: 29.517 },
  { match: "Raate, Finland", region: "Eastern Front", area: "Finland", latitude: 64.847, longitude: 29.33 },
  { match: "Tolvajärvi", region: "Eastern Front", area: "Karelia", latitude: 62.283, longitude: 31.483 },
  { match: "Campobasso", region: "Mediterranean", area: "Italy", latitude: 41.56, longitude: 14.663 },
  { match: "Eglio", region: "Mediterranean", area: "Italy", latitude: 44.08, longitude: 10.35 },
  { match: "Melfa River", region: "Mediterranean", area: "Italy", latitude: 41.5, longitude: 13.66 },
  { match: "Minturno", region: "Mediterranean", area: "Italy", latitude: 41.264, longitude: 13.745 },
  { match: "Anzio", region: "Mediterranean", area: "Italy", latitude: 41.448, longitude: 12.622 },
  { match: "Castelforte", region: "Mediterranean", area: "Italy", latitude: 41.296, longitude: 13.828 },
  { match: "Gaggio Montano", region: "Mediterranean", area: "Italy", latitude: 44.197, longitude: 10.935 },
  { match: "Persano", region: "Mediterranean", area: "Italy", latitude: 40.538, longitude: 15.052 },
  { match: "Paestum", region: "Mediterranean", area: "Italy", latitude: 40.422, longitude: 15.005 },
  { match: "Parma", region: "Mediterranean", area: "Italy", latitude: 44.801, longitude: 10.328 },
  { match: "Porta San Paolo, Rome", region: "Mediterranean", area: "Italy", latitude: 41.877, longitude: 12.481 },
  { match: "Regalbuto", region: "Mediterranean", area: "Sicily", latitude: 37.651, longitude: 14.64 },
  { match: "Santa Maria Infante", region: "Mediterranean", area: "Italy", latitude: 41.298, longitude: 13.758 },
  { match: "Sinagoga, Italy", region: "Mediterranean", area: "Italy", latitude: 41.47, longitude: 13.81 },
  { match: "Bologna", region: "Mediterranean", area: "Italy", latitude: 44.495, longitude: 11.343 },
  { match: "Cesaro, Sicily", region: "Mediterranean", area: "Sicily", latitude: 37.844, longitude: 14.712 },
  { match: "Gela, Sicily", region: "Mediterranean", area: "Sicily", latitude: 37.067, longitude: 14.25 },
  { match: "Northwest of Biscari", region: "Mediterranean", area: "Sicily", latitude: 37.06, longitude: 14.48 },
  { match: "Palma di Montechiaro", region: "Mediterranean", area: "Sicily", latitude: 37.193, longitude: 13.766 },
  { match: "Syracuse, Sicily", region: "Mediterranean", area: "Sicily", latitude: 37.075, longitude: 15.287 },
  { match: "Babali Hani", region: "Mediterranean", area: "Crete", latitude: 35.43, longitude: 24.13 },
  { match: "Kastelli, Crete", region: "Mediterranean", area: "Crete", latitude: 35.495, longitude: 23.655 },
  { match: "Maleme", region: "Mediterranean", area: "Crete", latitude: 35.524, longitude: 23.848 },
  { match: "Profitilias, Crete", region: "Mediterranean", area: "Crete", latitude: 35.535, longitude: 24.06 },
  { match: "Canea, Crete", region: "Mediterranean", area: "Crete", latitude: 35.513, longitude: 24.018 },
  { match: "Koritsa", region: "Mediterranean", area: "Greece", latitude: 40.619, longitude: 20.781 },
  { match: "Leros, Greece", region: "Mediterranean", area: "Greece", latitude: 37.147, longitude: 26.851 },
  { match: "Northern Greece", region: "Mediterranean", area: "Greece", latitude: 40.64, longitude: 22.944 },
  { match: "Thrace, Bulgarian-Occupied Greece", region: "Mediterranean", area: "Greece", latitude: 41.15, longitude: 25.05 },
  { match: "Leskovic", region: "Mediterranean", area: "Albania", latitude: 40.151, longitude: 20.597 },
  { match: "Scialesi, Albania", region: "Mediterranean", area: "Albania", latitude: 40.35, longitude: 20.08 },
  { match: "Alibunara", region: "Mediterranean", area: "Yugoslavia", latitude: 45.081, longitude: 20.966 },
  { match: "Drvar", region: "Mediterranean", area: "Yugoslavia", latitude: 44.374, longitude: 16.38 },
  { match: "Palesnik", region: "Mediterranean", area: "Croatia", latitude: 45.694, longitude: 16.953 },
  { match: "Pirot", region: "Mediterranean", area: "Yugoslavia", latitude: 43.153, longitude: 22.586 },
  { match: "Anjiajia, Madagascar", region: "Mediterranean", area: "Madagascar", latitude: -16.43, longitude: 46.6 },
  { match: "Tobruk", region: "Mediterranean", area: "Libya", latitude: 32.084, longitude: 23.976, theater: 'dto' },
  { match: "Gabr Saleh", region: "Mediterranean", area: "Libya", latitude: 31.333, longitude: 24.3, theater: 'dto' },
  { match: "Sidi Rezegh", region: "Mediterranean", area: "Libya", latitude: 31.832, longitude: 24.052, theater: 'dto' },
  { match: "Bir el Gubi", region: "Mediterranean", area: "Libya", latitude: 31.522, longitude: 23.973, theater: 'dto' },
  { match: "Derna, Libya", region: "Mediterranean", area: "Libya", latitude: 32.764, longitude: 22.637, theater: 'dto' },
  { match: "Mersa el Brega", region: "Mediterranean", area: "Libya", latitude: 30.406, longitude: 19.574, theater: 'dto' },
  { match: "Nezvet Ghirba", region: "Mediterranean", area: "Libya", latitude: 31.65, longitude: 25.05, theater: 'dto' },
  { match: "Sidi Saleh", region: "Mediterranean", area: "Libya", latitude: 31.42, longitude: 22.6, theater: 'dto' },
  { match: "Halfaya Pass", region: "Mediterranean", area: "Egypt", latitude: 31.5, longitude: 25.183, theater: 'dto' },
  { match: "Medjez el Bab", region: "Mediterranean", area: "Tunisia", latitude: 36.65, longitude: 9.612, theater: 'dto' },
  { match: "Wadi Zigzaou", region: "Mediterranean", area: "Tunisia", latitude: 33.633, longitude: 10.3, theater: 'dto' },
  { match: "Kasserine Pass", region: "Mediterranean", area: "Tunisia", latitude: 35.257, longitude: 8.742, theater: 'dto' },
  { match: "Sidi Bou Zid", region: "Mediterranean", area: "Tunisia", latitude: 35.038, longitude: 9.485, theater: 'dto' },
  { match: "Roumana Ridge", region: "Mediterranean", area: "Tunisia", latitude: 33.833, longitude: 9.883, theater: 'dto' },
  { match: "Sbeitla", region: "Mediterranean", area: "Tunisia", latitude: 35.23, longitude: 9.12, theater: 'dto' },
  { match: "Mareth", region: "Mediterranean", area: "Tunisia", latitude: 33.633, longitude: 10.3, theater: 'dto' },
  { match: "Takrouna", region: "Mediterranean", area: "Tunisia", latitude: 36.15, longitude: 10.317, theater: 'dto' },
  { match: "Mehdia, Morocco", region: "Mediterranean", area: "Morocco", latitude: 34.261, longitude: -6.662, theater: 'dto' },
  { match: "Damascus, Syria", region: "Mediterranean", area: "Syria", latitude: 33.513, longitude: 36.277, theater: 'dto' },
  { match: "Mezze, Syria", region: "Mediterranean", area: "Syria", latitude: 33.503, longitude: 36.25, theater: 'dto' },
  { match: "Tug Argan Pass", region: "Mediterranean", area: "Somaliland", latitude: 9.933, longitude: 44.183, theater: 'dto' },
  { match: "Maungdaw", region: "Burma", area: "Arakan", latitude: 20.82, longitude: 92.365, theater: 'pto' },
  { match: "Toungoo", region: "Burma", area: "Central Burma", latitude: 18.933, longitude: 96.433, theater: 'pto' },
  { match: "Bhamo, Burma", region: "Burma", area: "North Burma", latitude: 24.254, longitude: 97.234, theater: 'pto' },
  { match: "Kantau, Burma", region: "Burma", area: "Hukawng Valley", latitude: 26.35, longitude: 96.6, theater: 'pto' },
  { match: "Mawlu, Burma", region: "Burma", area: "North Burma", latitude: 24.483, longitude: 96.317, theater: 'pto' },
  { match: "Warong, Burma", region: "Burma", area: "North Burma", latitude: 25.78, longitude: 97.65, theater: 'pto' },
  { match: "Payagyi", region: "Burma", area: "South Burma", latitude: 17.467, longitude: 96.517, theater: 'pto' },
  { match: "Walawbum", region: "Burma", area: "Hukawng Valley", latitude: 26.25, longitude: 96.767, theater: 'pto' },
  { match: "Ningthoukhong", region: "Burma", area: "Imphal", latitude: 24.574, longitude: 93.765, theater: 'pto' },
  { match: "Mutanchiang", region: "Pacific", area: "Manchukuo", latitude: 44.583, longitude: 129.6, theater: 'pto' },
  { match: "Nomonhan", region: "Pacific", area: "Manchukuo", latitude: 47.767, longitude: 118.517, theater: 'pto' },
  { match: "Chapei Province", region: "Pacific", area: "China", latitude: 31.26, longitude: 121.46, theater: 'pto' },
  { match: "Taierzhuang", region: "Pacific", area: "China", latitude: 34.56, longitude: 117.731, theater: 'pto' },
  { match: "Shanghai, China", region: "Pacific", area: "China", latitude: 31.23, longitude: 121.474, theater: 'pto' },
  { match: "Asun, Malaya", region: "Pacific", area: "Malaya", latitude: 6.292, longitude: 100.422, theater: 'pto' },
  { match: "Mauban, Bataan", region: "Pacific", area: "Philippines", latitude: 14.7, longitude: 120.433, theater: 'pto' },
  { match: "Baliuag, Luzon", region: "Pacific", area: "Philippines", latitude: 14.955, longitude: 120.896, theater: 'pto' },
  { match: "Corregidor", region: "Pacific", area: "Philippines", latitude: 14.387, longitude: 120.578, theater: 'pto' },
  { match: "Damulaan, Leyte", region: "Pacific", area: "Philippines", latitude: 10.678, longitude: 124.8, theater: 'pto' },
  { match: "Bauang, Luzon", region: "Pacific", area: "Philippines", latitude: 16.528, longitude: 120.333, theater: 'pto' },
  { match: "Davao, Mindanao", region: "Pacific", area: "Philippines", latitude: 7.191, longitude: 125.455, theater: 'pto' },
  { match: "Tamparan, Mindanao", region: "Pacific", area: "Philippines", latitude: 7.878, longitude: 124.331, theater: 'pto' },
  { match: "Soebang, Java", region: "Pacific", area: "Dutch East Indies", latitude: -6.571, longitude: 107.761, theater: 'pto' },
  { match: "Menado, Celebes", region: "Pacific", area: "Dutch East Indies", latitude: 1.475, longitude: 124.842, theater: 'pto' },
  { match: "Ramelau Mountains, Timor", region: "Pacific", area: "Timor", latitude: -8.917, longitude: 125.483, theater: 'pto' },
  { match: "Koepang, Timor", region: "Pacific", area: "Timor", latitude: -10.177, longitude: 123.607, theater: 'pto' },
  { match: "Sarmi", region: "Pacific", area: "New Guinea", latitude: -1.875, longitude: 138.751, theater: 'pto' },
  { match: "Chakila, New Guinea", region: "Pacific", area: "New Guinea", latitude: -3.22, longitude: 142.55, theater: 'pto' },
  { match: "Deniki", region: "Pacific", area: "Papua New Guinea", latitude: -8.902, longitude: 147.765, theater: 'pto' },
  { match: "Soupta, New Guinea", region: "Pacific", area: "Papua New Guinea", latitude: -8.88, longitude: 148.27, theater: 'pto' },
  { match: "Bougainville", region: "Pacific", area: "Solomon Islands", latitude: -6.245, longitude: 155.384, theater: 'pto' },
  { match: "Cape Torokina", region: "Pacific", area: "Solomon Islands", latitude: -6.246, longitude: 155.025, theater: 'pto' },
  { match: "Laiana, New Georgia", region: "Pacific", area: "Solomon Islands", latitude: -8.329, longitude: 157.274, theater: 'pto' },
  { match: "Tasimboko", region: "Pacific", area: "Solomon Islands", latitude: -9.442, longitude: 160.34, theater: 'pto' },
  { match: "Peleliu", region: "Pacific", area: "Palau Islands", latitude: 7.002, longitude: 134.224, theater: 'pto' },
  { match: "Guam", region: "Pacific", area: "Marianas", latitude: 13.444, longitude: 144.794, theater: 'pto' },
  { match: "Eniwetok", region: "Pacific", area: "Marshall Islands", latitude: 11.467, longitude: 162.189, theater: 'pto' },
  { match: "Okinawa", region: "Pacific", area: "Ryukyu Islands", latitude: 26.334, longitude: 127.806, theater: 'pto' },
  { match: "Chichagof Harbor", region: "Pacific", area: "Aleutians", latitude: 52.931, longitude: 173.244, theater: 'pto' },
  { match: "Near Bolotina, Russia", region: "Eastern Front", area: "Russia", latitude: 55.350, longitude: 32.850 },
  { match: "San Pablo Airstrip, Leyte", region: "Pacific", area: "Philippines", latitude: 10.958, longitude: 124.940, theater: 'pto' },
  { match: "Stavelot, Belgium", region: "Western Europe", area: "Ardennes", latitude: 50.394, longitude: 5.931 },
  { match: "Noville, Belgium", region: "Western Europe", area: "Ardennes", latitude: 50.062, longitude: 5.762 },
  { match: "Bütgenbach, Belgium", region: "Western Europe", area: "Ardennes", latitude: 50.427, longitude: 6.203 },
  { match: "Chaumont, Belgium", region: "Western Europe", area: "Ardennes", latitude: 49.914, longitude: 5.653 },
  { match: "Steimbke, Germany", region: "Western Europe", area: "Germany", latitude: 52.660, longitude: 9.399 },
  { match: "Essel, Germany", region: "Western Europe", area: "Germany", latitude: 52.687, longitude: 9.649 },
  { match: "Hademstorf, Germany", region: "Western Europe", area: "Germany", latitude: 52.711, longitude: 9.622 },
  /** Open ASL's own demo scenarios (board y, no real battle): pinned together in the Normandy bocage. */
  { match: 'Training ground, Normandy', region: 'Western Europe', area: 'Normandy', latitude: 49.07, longitude: -1.12 },
  /** Training grounds for Jay's Example Scenarios. */
  { match: "Jay's Training Ground, Normandy", region: 'Western Europe', area: 'Normandy', latitude: 49.27, longitude: -1.32 },
  { match: "Jay's Training Ground, Russia", region: 'Eastern Front', area: 'Russia', latitude: 54.95, longitude: 32.35 },
  /** The Full ASL test bed (board u, no real battle). */
  { match: 'Training ground, Eastern Front', region: 'Eastern Front', area: 'Russia', latitude: 54.2, longitude: 33.0 },
  /** The Full ASL British and Italians test bed (board u, no real battle). */
  { match: 'Training ground, Sicily', region: 'Mediterranean', area: 'Sicily', latitude: 37.45, longitude: 14.6 },
  /** The Full ASL Late War test bed, with Late War SS and Volksgrenadiers (board u, no real battle). */
  { match: 'Training ground, Ardennes', region: 'Western Europe', area: 'Ardennes', latitude: 50.2, longitude: 5.9 },
  /** S64: Edson's Ridge, south of Henderson Field. */
  { match: 'Henderson Field, Guadalcanal', region: 'Pacific', area: 'Solomon Islands', latitude: -9.457, longitude: 160.049, theater: 'pto' },
  /** S65: the Raiders' lines west of Lunga Ridge (Edson's Ridge). */
  { match: 'Lunga Ridge, Guadalcanal', region: 'Pacific', area: 'Solomon Islands', latitude: -9.46, longitude: 160.04, theater: 'pto' },
  /** S66: the Matanikau footbridge, upstream of the river mouth. */
  { match: 'Matanikau River', region: 'Pacific', area: 'Solomon Islands', latitude: -9.43, longitude: 159.93, theater: 'pto' },
  /** S67: Nhpum Ga in the Kachin hills, north Burma (approximate; the CBI theater is pinned with the Pacific). */
  { match: 'Nhpum Ga', region: 'Burma', area: 'Kachin Hills', latitude: 26.55, longitude: 96.65, theater: 'pto' },
  /** S68: Charpate, north of Myitkyina (approximate). */
  { match: 'Charpate', region: 'Burma', area: 'Myitkyina', latitude: 25.45, longitude: 97.38, theater: 'pto' },
  /** S69: the beachhead north of Charan Kanoa, Saipan. */
  { match: 'Charan Kanoa', region: 'Pacific', area: 'Marianas', latitude: 15.15, longitude: 145.71, theater: 'pto' },
  /** S70: the Romauldo Hills caves, north-west Angaur, Palau Islands (approximate). */
  { match: 'Angaur Island', region: 'Pacific', area: 'Palau Islands', latitude: 6.915, longitude: 134.13, theater: 'pto' },
  /** S71: Potpot, near the Lingayen Gulf beachhead, Luzon (approximate). */
  { match: 'Potpot Luzon', region: 'Pacific', area: 'Philippines', latitude: 16.0, longitude: 120.55, theater: 'pto' },
  /** The Pacific demo (board o, no real battle): pinned on Guadalcanal. */
  { match: 'Training ground, Solomon Islands', region: 'Pacific', area: 'Solomon Islands', latitude: -9.43, longitude: 160.05, theater: 'pto' },
  /** The Pacific vehicles demo (board o, no real battle): pinned on Saipan. */
  { match: 'Training ground, Mariana Islands', region: 'Pacific', area: 'Marianas', latitude: 15.18, longitude: 145.75, theater: 'pto' },
];

/**
 * Where a card's history puts the fight more precisely than its dateline does. Scenarios that share a
 * dateline would otherwise share one pin, which the atlas can never pull apart by zooming.
 */
const SCENARIO_SPOTS: Record<string, { latitude: number; longitude: number }> = {
  /** 194th IR north of the Stalingrad-1 station, pushing for the central ferry landings. */
  'sk-s35': { latitude: 48.715, longitude: 44.533 },
  /** Bread Factory #2, just south of the Barrikady works. */
  'sk-s18': { latitude: 48.779, longitude: 44.572 },
};

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function isoDate(value: string | undefined): string | null {
  const m = value?.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTHS[m[2]!.toLowerCase()];
  return month ? `${m[3]}-${String(month).padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
}

function facets(s: ScenarioDef) {
  const units = s.forces.flatMap((force) => force.units.map((unit) => ({ ...unit, forceSide: force.side })));
  const defs = units.map((u) => COUNTERS[u.def]).filter((d): d is NonNullable<typeof d> => d !== undefined);
  const vehicles = defs.filter((d) => d!.kind === 'vehicle').map((d) => (d!.kind === 'vehicle' ? d!.name : d!.id));
  const guns = defs
    .filter((d) => d!.kind === 'gun')
    .map((d) => (d!.kind === 'gun' ? `${d.nationality} ${d.type} ${d.caliber}${d.barrel ?? ''}` : d!.id));
  const unitClasses = Array.from(new Set(defs.map((d) => d!.kind)));
  return {
    // The nations whose troops fight: each side's own and those of its personnel counters. Counter sets a side uses only
    // for equipment (Free French with American SW) do not make it that nation's scenario.
    nations: Array.from(
      new Set(
        s.sides.flatMap((side) => [
          side.nationality,
          ...units.filter((u) => u.forceSide === side.side).flatMap((u) => {
            const d = COUNTERS[u.def];
            return d && (d.kind === 'squad' || d.kind === 'hs' || d.kind === 'crew' || d.kind === 'leader') ? [d.nationality] : [];
          }),
        ]),
      ),
    ),
    vehicles: Array.from(new Set(vehicles)),
    guns: Array.from(new Set(guns)),
    unitClasses,
    unitCount: units.reduce((sum, u) => sum + u.count, 0),
  };
}

export function scenarioCatalogEntry(s: ScenarioDef): ScenarioCatalogEntry | null {
  // The longest match is the most specific: 'Red Barricades, Stalingrad' is the Barricades, not the city.
  const geo = ETO_PLACES.filter((place) => s.place?.includes(place.match)).sort((a, b) => b.match.length - a.match.length)[0];
  if (!geo) return null;
  const f = facets(s);
  const dateISO = isoDate(s.date);
  const productName = productById(s.product)?.name ?? '';
  const { theater = 'eto', ...where } = geo;
  const entry: Omit<ScenarioCatalogEntry, 'searchText'> = {
    id: s.id,
    rulesetId: scenarioRuleset(s),
    theater,
    theaterName: THEATER_NAMES[theater],
    ...where,
    ...SCENARIO_SPOTS[s.id],
    dateISO,
    year: dateISO ? Number(dateISO.slice(0, 4)) : null,
    month: s.month,
    number: scenarioNumber(s),
    name: scenarioName(s),
    title: s.title,
    place: s.place ?? '',
    product: s.product ?? '',
    productName,
    designer: s.designer ?? '',
    playable: isPlayable(s),
    turns: s.turns,
    halfFinalTurn: s.halfFinalTurn,
    ...f,
  };
  return {
    ...entry,
    searchText: [entry.number, entry.title, entry.place, s.date ?? '', entry.dateISO ?? '', entry.productName, entry.designer, ...entry.nations, ...entry.vehicles, ...entry.guns]
      .join(' ')
      .toLocaleLowerCase(),
  };
}

/** Every scenario with a dateline the atlas can pin: the historical cards and Open ASL's demo scenarios. */
export const SCENARIO_CATALOG: ScenarioCatalogEntry[] = ALL_SCENARIOS.filter((s) => !s.devOnly).map(scenarioCatalogEntry).filter((x): x is ScenarioCatalogEntry => x !== null);

export const THEATERS: ReadonlyArray<{ id: TheaterId; short: string; name: string; enabled: boolean; center: [number, number]; zoom: number }> = [
  { id: 'eto', short: 'ETO', name: 'European Theater', enabled: true, center: [18, 49], zoom: 3.2 },
  { id: 'pto', short: 'PTO', name: 'Pacific Theater', enabled: true, center: [135, 10], zoom: 2.5 },
  { id: 'dto', short: 'DTO', name: 'Desert Theater', enabled: false, center: [19, 29], zoom: 3 },
  { id: 'korea', short: 'Korea', name: 'Korean War', enabled: false, center: [127.5, 37.5], zoom: 4 },
];

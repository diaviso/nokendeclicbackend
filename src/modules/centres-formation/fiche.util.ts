/**
 * Fiche d'identification d'un centre (F01) : ce qu'elle doit contenir avant
 * d'être mise en ligne.
 */

/** Champs de la fiche lus par le contrôle de complétude. */
export interface FicheControlee {
  departement?: string | null;
  adresse?: string | null;
  ville?: string | null;
  milieu?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  statut?: string | null;
  typeEtablissement?: string | null;
  domaines?: string | null;
  filieres?: string[] | null;
  diplomes?: string[] | null;
  duree?: string | null;
  typesFormation?: string[] | null;
  regimes?: string[] | null;
  conditionsAdmission?: string[] | null;
  niveauxEntree?: string[] | null;
  accepteSansDiplome?: boolean | null;
  contactNom?: string | null;
  contactFonction?: string | null;
  telephone?: string | null;
}

const OBLIGATOIRES: [string, (f: FicheControlee) => unknown][] = [
  ['Département', (f) => f.departement],
  ['Quartier ou village', (f) => f.adresse],
  ['Commune', (f) => f.ville],
  ['Milieu', (f) => f.milieu],
  ['Position GPS', (f) => f.latitude != null && f.longitude != null],
  ['Statut', (f) => f.statut],
  ["Type d'établissement", (f) => f.typeEtablissement],
  ['Spécialité', (f) => f.domaines],
  ['Filières', (f) => f.filieres?.length],
  ['Diplômes préparés', (f) => f.diplomes?.length],
  ['Durée de formation', (f) => f.duree],
  ['Types de formation', (f) => f.typesFormation?.length],
  ['Régime', (f) => f.regimes?.length],
  ["Conditions d'admission", (f) => f.conditionsAdmission?.length],
  ["Niveau d'entrée", (f) => f.niveauxEntree?.length],
  ['Jeunes sans diplôme', (f) => f.accepteSansDiplome != null],
  ['Personne à contacter', (f) => f.contactNom],
  ['Fonction du contact', (f) => f.contactFonction],
  ['Téléphone', (f) => f.telephone],
];

/** Nombre de champs obligatoires, pour exprimer un taux de complétude. */
export const TOTAL_OBLIGATOIRES = OBLIGATOIRES.length;

/**
 * Champs obligatoires absents. Le sigle et le courriel n'en font pas partie :
 * certains établissements n'en ont pas, et les exiger pousserait à en inventer.
 */
export function champsManquants(fiche: FicheControlee): string[] {
  return OBLIGATOIRES.filter(([, lire]) => !lire(fiche)).map(([nom]) => nom);
}

/** Nom réduit à ses lettres et chiffres, pour comparer deux saisies. */
export function nomComparable(nom: string): string {
  return nom
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Neuf derniers chiffres : « +221 77 … » et « 77 … » sont le même numéro. */
export function telephoneComparable(telephone?: string | null): string {
  const chiffres = (telephone ?? '').replace(/\D/g, '');
  return chiffres.length >= 9 ? chiffres.slice(-9) : '';
}

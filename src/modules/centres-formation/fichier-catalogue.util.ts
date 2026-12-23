import { extname } from 'path';
import { reparerNomFichier } from '../storage/storage.service';

/** Poids maximal d'un catalogue. */
export const TAILLE_MAX_CATALOGUE = 15 * 1024 * 1024;

const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const debutePar = (octets: Buffer, ...signature: number[]) =>
  signature.every((valeur, i) => octets[i] === valeur);

const estPdf = (o: Buffer) => o.subarray(0, 1024).includes('%PDF-');
const estJpeg = (o: Buffer) => debutePar(o, 0xff, 0xd8, 0xff);

/** Formats acceptés : type MIME servi, et signature attendue dans le fichier. */
const FORMATS: Record<
  string,
  { mime: string; valide: (octets: Buffer) => boolean }
> = {
  '.pdf': { mime: 'application/pdf', valide: estPdf },
  '.jpg': { mime: 'image/jpeg', valide: estJpeg },
  '.jpeg': { mime: 'image/jpeg', valide: estJpeg },
  '.png': {
    mime: 'image/png',
    valide: (o) => debutePar(o, 0x89, 0x50, 0x4e, 0x47),
  },
  '.webp': {
    mime: 'image/webp',
    valide: (o) =>
      debutePar(o, 0x52, 0x49, 0x46, 0x46) &&
      o.subarray(8, 12).toString('latin1') === 'WEBP',
  },
  '.doc': {
    mime: 'application/msword',
    valide: (o) => debutePar(o, 0xd0, 0xcf, 0x11, 0xe0),
  },
  '.docx': {
    mime: DOCX,
    valide: (o) => debutePar(o, 0x50, 0x4b, 0x03, 0x04) && o.includes('word/'),
  },
};

/**
 * Type MIME à servir, ou `null` si le fichier est refusé.
 *
 * Le contenu est vérifié, pas seulement le nom ni le type annoncé par le
 * navigateur : le document sera ouvert par des jeunes sur leur téléphone, un
 * programme renommé en « .pdf » ne doit pas passer.
 */
export function typeCatalogue(fichier: Express.Multer.File): string | null {
  const extension = extname(
    reparerNomFichier(fichier.originalname),
  ).toLowerCase();
  const format = FORMATS[extension];
  return format && format.valide(fichier.buffer) ? format.mime : null;
}

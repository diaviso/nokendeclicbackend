import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Couleurs proposées pour une diapo sans visuel, ou pour son accent. */
export const TEINTES_PUBLICITE = [
  'bleu',
  'indigo',
  'emeraude',
  'sarcelle',
  'ambre',
  'orange',
  'rose',
  'ardoise',
] as const;

/** Annonce publicitaire, saisie par l'administration. */
export class PubliciteDto {
  @ApiProperty({ example: 'Formation gratuite en développement web' })
  @IsString()
  @MinLength(2)
  @MaxLength(90)
  titre: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(220)
  @IsOptional()
  texte?: string;

  @ApiPropertyOptional({ example: 'Orange Digital Center' })
  @IsString()
  @MaxLength(80)
  @IsOptional()
  annonceur?: string;

  @ApiPropertyOptional({
    description: 'Adresse externe (https://…) ou chemin interne (/offres/12)',
  })
  @IsString()
  @MaxLength(500)
  @Matches(/^(https?:\/\/\S+|\/\S*)$/, {
    message:
      'Le lien doit commencer par https:// ou par / (page de la plateforme)',
  })
  @IsOptional()
  lien?: string;

  @ApiPropertyOptional({ example: 'Je découvre' })
  @IsString()
  @MaxLength(30)
  @IsOptional()
  libelleBouton?: string;

  @ApiPropertyOptional({ enum: TEINTES_PUBLICITE })
  @IsIn([...TEINTES_PUBLICITE])
  @IsOptional()
  teinte?: string;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  estActive?: boolean;

  @ApiPropertyOptional({
    description: 'Début de diffusion (ISO), vide = immédiat',
  })
  @IsDateString()
  @IsOptional()
  debut?: string | null;

  @ApiPropertyOptional({
    description: 'Fin de diffusion (ISO), vide = sans fin',
  })
  @IsDateString()
  @IsOptional()
  fin?: string | null;
}

/** Nouvel ordre du diaporama : la liste complète des identifiants. */
export class OrdrePublicitesDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMaxSize(200)
  @IsInt({ each: true })
  @Min(1, { each: true })
  ids: number[];
}

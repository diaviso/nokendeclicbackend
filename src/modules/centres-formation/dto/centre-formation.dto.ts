import { applyDecorators } from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StatutModeration } from '../../../generated/prisma';

/** Texte court facultatif ; `null` efface la valeur enregistrée. */
const TexteCourt = (max = 160) =>
  applyDecorators(
    ApiPropertyOptional({ nullable: true }),
    IsOptional(),
    IsString(),
    MaxLength(max),
  );

/** Liste facultative de libellés courts. */
const Libelles = () =>
  applyDecorators(
    ApiPropertyOptional({ type: [String] }),
    IsOptional(),
    IsArray(),
    ArrayMaxSize(40),
    IsString({ each: true }),
    MinLength(1, { each: true }),
    MaxLength(120, { each: true }),
  );

/** Fiche d'un centre de formation, saisie par l'administration. */
export class CentreFormationDto {
  @ApiProperty({ example: 'Centre de formation professionnelle de Ziguinchor' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  nom: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(2000)
  @IsOptional()
  description?: string | null;

  @ApiPropertyOptional({ example: 'Numérique, couture, BTP' })
  @IsString()
  @MaxLength(300)
  @IsOptional()
  domaines?: string | null;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(200)
  @IsOptional()
  adresse?: string | null;

  @ApiPropertyOptional({ example: 'Ziguinchor' })
  @IsString()
  @MaxLength(120)
  @IsOptional()
  ville?: string | null;

  @ApiPropertyOptional({ example: 'Ziguinchor' })
  @IsString()
  @MaxLength(120)
  @IsOptional()
  region?: string | null;

  @ApiPropertyOptional({ example: '+221 33 000 00 00' })
  @IsString()
  @MaxLength(40)
  @IsOptional()
  telephone?: string | null;

  @ApiPropertyOptional()
  @IsEmail()
  @MaxLength(200)
  @IsOptional()
  emailContact?: string | null;

  @ApiPropertyOptional({ example: 'https://cfp.sn' })
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(300)
  @IsOptional()
  siteWeb?: string | null;

  @ApiPropertyOptional({ description: 'Visible du public' })
  @IsBoolean()
  @IsOptional()
  estPublie?: boolean;

  /* Fiche d'identification (F01) */

  @ApiPropertyOptional({ nullable: true, example: 'ZG-ZIG-05' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  code?: string | null;

  @TexteCourt(60)
  sigle?: string | null;

  @TexteCourt()
  departement?: string | null;

  @TexteCourt(40)
  milieu?: string | null;

  /** Bornes du Sénégal : une latitude et une longitude inversées sont refusées. */
  @ApiPropertyOptional({ nullable: true, example: 12.57788 })
  @IsOptional()
  @IsNumber()
  @Min(12)
  @Max(17)
  latitude?: number | null;

  @ApiPropertyOptional({ nullable: true, example: -16.27352 })
  @IsOptional()
  @IsNumber()
  @Min(-18)
  @Max(-11)
  longitude?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  positionApproximative?: boolean;

  @TexteCourt()
  statut?: string | null;

  @TexteCourt()
  typeEtablissement?: string | null;

  @Libelles()
  filieres?: string[];

  @Libelles()
  diplomes?: string[];

  @TexteCourt()
  duree?: string | null;

  @Libelles()
  typesFormation?: string[];

  @Libelles()
  regimes?: string[];

  @Libelles()
  conditionsAdmission?: string[];

  @Libelles()
  niveauxEntree?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsBoolean()
  accepteSansDiplome?: boolean | null;

  @TexteCourt()
  contactNom?: string | null;

  @TexteCourt()
  contactFonction?: string | null;

  @ApiPropertyOptional({
    description:
      "La personne accepte d'être contactée : son nom est montré aux membres",
  })
  @IsOptional()
  @IsBoolean()
  contactAccepte?: boolean;
}

/** Comptes partenaires qui gèrent un centre : remplace la liste entière. */
export class GestionnairesDuCentreDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  @Min(1, { each: true })
  userIds: number[];
}

/** Titre et présentation d'un catalogue ; le fichier part à côté. */
export class CatalogueDto {
  @ApiProperty({ example: 'Catalogue des formations 2027' })
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  titre: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;
}

export class DecisionCatalogueDto {
  @ApiProperty({ enum: ['PUBLIEE', 'REFUSEE'] })
  @IsIn(['PUBLIEE', 'REFUSEE'])
  statut: 'PUBLIEE' | 'REFUSEE';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motif?: string;
}

export class CataloguesFiltreDto {
  @ApiPropertyOptional({ enum: StatutModeration })
  @IsOptional()
  @IsEnum(StatutModeration)
  statut?: StatutModeration;
}

/** Période d'un tableau de bord, en jours ; 0 pour tout l'historique. */
export class PeriodeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3650)
  jours?: number;
}

export class ConsultationCentreDto {
  @ApiPropertyOptional({
    description:
      'Identifiant aléatoire du navigateur, pour un visiteur sans compte',
  })
  @IsOptional()
  @IsUUID()
  visiteur?: string;
}

/** Formations dispensées par un centre : remplace la liste entière. */
export class FormationsDuCentreDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMaxSize(500)
  @IsInt({ each: true })
  @Min(1, { each: true })
  offreIds: number[];
}

export class CentresFiltreDto {
  @ApiPropertyOptional()
  @IsString()
  @MaxLength(120)
  @IsOptional()
  region?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(120)
  @IsOptional()
  search?: string;

  @ApiPropertyOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  @IsOptional()
  limit?: number;
}

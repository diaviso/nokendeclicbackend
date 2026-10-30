import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const TRANCHES_AGE = [
  '0-17',
  '18-25',
  '26-35',
  '36-45',
  '46-55',
  '56-65',
  '65+',
  'Non précisé',
] as const;

/** Critères de ciblage. Un critère vide ne restreint rien. */
export class FiltresAnnonceDto {
  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsIn(['MEMBRE', 'PARTENAIRE', 'ADMIN'], { each: true })
  @IsOptional()
  roles?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @ArrayMaxSize(14)
  @IsString({ each: true })
  @IsOptional()
  regions?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @ArrayMaxSize(60)
  @IsString({ each: true })
  @IsOptional()
  departements?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsIn(
    [
      'NON_PRECISE',
      'EN_RECHERCHE',
      'EN_POSTE',
      'ETUDIANT',
      'FREELANCE',
      'CHOMAGE',
      'RECONVERSION',
    ],
    { each: true },
  )
  @IsOptional()
  statuts?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsIn(['HOMME', 'FEMME', 'AUTRE', 'NON_PRECISE'], { each: true })
  @IsOptional()
  sexes?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsIn(TRANCHES_AGE as unknown as string[], { each: true })
  @IsOptional()
  tranchesAge?: string[];
}

export class ApercuAnnonceDto {
  @ApiPropertyOptional({ type: FiltresAnnonceDto })
  @ValidateNested()
  @Type(() => FiltresAnnonceDto)
  @IsOptional()
  filtres?: FiltresAnnonceDto;
}

export class EnvoyerAnnonceDto extends ApercuAnnonceDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  titre!: string;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  message!: string;

  @ApiPropertyOptional({
    description: 'Adresse https, ou chemin de la plateforme',
  })
  @IsString()
  @MaxLength(500)
  @Matches(/^(https:\/\/\S+|\/\S*)$/, {
    message: 'Le lien doit commencer par https:// ou /',
  })
  @IsOptional()
  lien?: string;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  avecEmail?: boolean;
}

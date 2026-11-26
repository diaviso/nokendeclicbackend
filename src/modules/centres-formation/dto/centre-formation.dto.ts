import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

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
  description?: string;

  @ApiPropertyOptional({ example: 'Numérique, couture, BTP' })
  @IsString()
  @MaxLength(300)
  @IsOptional()
  domaines?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(200)
  @IsOptional()
  adresse?: string;

  @ApiPropertyOptional({ example: 'Ziguinchor' })
  @IsString()
  @MaxLength(120)
  @IsOptional()
  ville?: string;

  @ApiPropertyOptional({ example: 'Ziguinchor' })
  @IsString()
  @MaxLength(120)
  @IsOptional()
  region?: string;

  @ApiPropertyOptional({ example: '+221 33 000 00 00' })
  @IsString()
  @MaxLength(40)
  @IsOptional()
  telephone?: string;

  @ApiPropertyOptional()
  @IsEmail()
  @MaxLength(200)
  @IsOptional()
  emailContact?: string;

  @ApiPropertyOptional({ example: 'https://cfp.sn' })
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(300)
  @IsOptional()
  siteWeb?: string;

  @ApiPropertyOptional({ description: 'Visible du public' })
  @IsBoolean()
  @IsOptional()
  estPublie?: boolean;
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

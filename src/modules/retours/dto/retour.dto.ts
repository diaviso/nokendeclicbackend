import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsNumber,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateRetourDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  contenu: string;

  @ApiProperty()
  @IsNumber()
  offreId: number;

  /** Bilan d'une structure sur son propre recrutement ; ignoré sinon. */
  @ApiPropertyOptional({ example: 25 })
  @IsInt()
  @Min(0)
  @Max(100000)
  @IsOptional()
  candidaturesRecues?: number;

  @ApiPropertyOptional({ example: 2 })
  @IsInt()
  @Min(0)
  @Max(100000)
  @IsOptional()
  recrutes?: number;
}

export class UpdateRetourDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  contenu: string;
}

export class ReplyRetourDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  contenu: string;
}

import { IsString, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ResendAllDto {
  @ApiProperty({ example: '-82065956827356' })
  @IsString()
  @Matches(/^-?\d+$/)
  chatId!: string;
}

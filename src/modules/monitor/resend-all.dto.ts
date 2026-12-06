import { IsString, Matches } from 'class-validator';

export class ResendAllDto {
  @IsString()
  @Matches(/^-?\d+$/)
  chatId!: string;
}

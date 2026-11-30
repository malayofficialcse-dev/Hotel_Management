import { IsEmail, IsNotEmpty, IsOptional, MinLength } from "class-validator";

export class RegisterDto {
  @IsEmail()
  email: string;

  @MinLength(12)
  password: string;

  @IsNotEmpty()
  name: string;

  @IsOptional()
  phone?: string;
}

export class LoginDto {
  @IsNotEmpty()
  email: string;

  @IsNotEmpty()
  password: string;
}

export class RefreshTokenDto {
  @IsNotEmpty()
  refreshToken: string;
}


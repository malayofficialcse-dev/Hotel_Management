import { IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from "class-validator";

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;
}

export class AddWishlistDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  hotelId: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(160)
  hotelName: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  hotelCity: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(512)
  image: string;

  @IsNumber()
  @Min(0)
  price: number;
}

export class SyncUserProfileDto {
  @IsNotEmpty()
  @IsString()
  id: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  email: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  avatarUrl?: string;
}

import { Module } from '@nestjs/common';
import { ApiService } from './apiservice/api.service';
import { LoginService } from './apiservice/login.service';

@Module({
  providers: [ApiService, LoginService],
  exports: [ApiService, LoginService],
})
export class HeliosModule {}

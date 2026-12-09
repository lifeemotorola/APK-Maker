import { Container } from '@cloudflare/containers';
// FFmpeg assembly box. Runs the renderer/ image (Node + FFmpeg) which pulls the
// normalized scene clips from R2 over the S3 API, concatenates them into one
// MP4 and writes the final file and a poster frame back to the bucket.
//
// Credentials never live in the image: the Worker's R2 S3 secrets are
// forwarded into the container as environment variables at start time.
export class FFmpegContainer extends Container {
  defaultPort = 8080;
  requiredPorts = [8080];
  sleepAfter = '30m';
  enableInternet = true;
  constructor(ctx, env) {
    super(ctx, env);
    this.envVars = {
      R2_ACCESS_KEY_ID: env.R2_ACCESS_KEY_ID || '',
      R2_SECRET_ACCESS_KEY: env.R2_SECRET_ACCESS_KEY || '',
      R2_ENDPOINT: env.R2_ENDPOINT || '',
      R2_BUCKET: env.R2_BUCKET || '',
    };
  }
}

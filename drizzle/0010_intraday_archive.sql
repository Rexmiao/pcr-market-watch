CREATE TABLE `intraday_capture_state` (
  `id` text PRIMARY KEY NOT NULL,
  `started_at` text NOT NULL,
  `updated_at` text NOT NULL,
  `last_request_at` integer NOT NULL DEFAULT 0,
  `backoff_until` integer NOT NULL DEFAULT 0,
  `backoff_code` text,
  `lease_token` text,
  `lease_until` integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE `intraday_minute_slots` (
  `minute_bucket` text PRIMARY KEY NOT NULL,
  `observation_date` text NOT NULL,
  `mode` text NOT NULL,
  `status` text NOT NULL,
  `requested_at` text NOT NULL,
  `completed_at` text
);
--> statement-breakpoint
CREATE TABLE `intraday_minute_samples` (
  `minute_bucket` text NOT NULL,
  `observation_date` text NOT NULL,
  `symbol` text NOT NULL CHECK (`symbol` IN ('SPY','SPX')),
  `requested_at` text NOT NULL,
  `received_at` text NOT NULL,
  `status` text NOT NULL,
  `error_code` text,
  `payload_gzip_base64` text NOT NULL,
  `payload_bytes` integer NOT NULL CHECK (`payload_bytes` > 0 AND `payload_bytes` <= 300000),
  `compressed_bytes` integer NOT NULL CHECK (`compressed_bytes` > 0 AND `compressed_bytes` <= 128000),
  PRIMARY KEY (`minute_bucket`,`symbol`)
);
--> statement-breakpoint
CREATE INDEX `intraday_minute_samples_by_day` ON `intraday_minute_samples` (`observation_date`,`symbol`,`minute_bucket`);
--> statement-breakpoint
CREATE TRIGGER `intraday_minute_samples_no_update` BEFORE UPDATE ON `intraday_minute_samples` BEGIN SELECT RAISE(ABORT,'Intraday samples are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER `intraday_minute_samples_no_delete` BEFORE DELETE ON `intraday_minute_samples` BEGIN SELECT RAISE(ABORT,'Intraday samples are append-only'); END;

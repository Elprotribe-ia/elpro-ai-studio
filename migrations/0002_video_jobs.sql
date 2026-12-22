-- ELPRO AI STUDIO: durable metadata for video-generation requests.
-- This migration does not enqueue jobs or deduct credits.

CREATE TABLE IF NOT EXISTS video_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  pipeline TEXT NOT NULL,
  prompt TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL,
  input_asset_ref TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'queued', 'processing', 'succeeded', 'failed', 'cancelled')),
  queue_message_id TEXT,
  runner_job_id TEXT,
  output_key TEXT,
  error_code TEXT,
  error_message TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, request_id)
);

CREATE INDEX IF NOT EXISTS idx_video_jobs_status_created
  ON video_jobs(status, created_at);

CREATE INDEX IF NOT EXISTS idx_video_jobs_user_created
  ON video_jobs(user_id, created_at);

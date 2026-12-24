export function ensureIndexes(db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_artifacts_project ON artifacts(project);
    -- A file's revisions newest first: the latest-revision and history reads stop after a seek.
    CREATE INDEX IF NOT EXISTS idx_artifacts_file_rev ON artifacts(project, file_path, rev DESC);
    CREATE INDEX IF NOT EXISTS idx_artifacts_created ON artifacts(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_artifacts_origin_thread
      ON artifacts(project, origin_thread_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_workspace_projects_last_worked
      ON workspace_projects(last_worked_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_threads_project_updated
      ON chat_threads(project_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_threads_project_archived
      ON chat_threads(project_id, archived, id);
    CREATE INDEX IF NOT EXISTS idx_chat_events_thread_event
      ON chat_events(thread_id, event_id ASC);
    CREATE INDEX IF NOT EXISTS idx_chat_events_kind_thread_event_desc
      ON chat_events(kind, thread_id, event_id DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_events_canonical_identity
      ON chat_events(thread_id, canonical_event_id)
      WHERE canonical_event_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_events_turn_sequence
      ON chat_events(thread_id, turn_id, local_sequence)
      WHERE schema_version > 0;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_events_progressive_identity
      ON chat_events(thread_id, turn_id, progressive_key)
      WHERE schema_version > 0 AND progressive_key IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_events_provider_delivery
      ON chat_events(thread_id, provider_correlation_key, provider_event_id)
      WHERE schema_version > 0
        AND provider_correlation_key IS NOT NULL
        AND provider_event_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_chat_attachments_thread_created
      ON chat_attachments(thread_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_attachments_project_created
      ON chat_attachments(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_attachments_created
      ON chat_attachments(created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_continuity_sources_owner_turn
      ON continuity_event_sources(thread_id, json_extract(source_json,'$.turnId'), event_id);
    CREATE INDEX IF NOT EXISTS idx_continuity_sources_owner_kind
      ON continuity_event_sources(thread_id, json_extract(source_json,'$.kind'), event_id);

    CREATE INDEX IF NOT EXISTS idx_provider_files_provider_project
      ON provider_files(provider_id, project_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_provider_files_remote
      ON provider_files(provider_id, remote_file_id);
    CREATE INDEX IF NOT EXISTS idx_provider_files_sha
      ON provider_files(provider_id, project_id, sha256, size_bytes);
    CREATE INDEX IF NOT EXISTS idx_provider_files_last_used
      ON provider_files(last_used_at DESC);

    CREATE INDEX IF NOT EXISTS idx_provider_vector_stores_provider_project
      ON provider_vector_stores(provider_id, project_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_provider_vector_stores_remote
      ON provider_vector_stores(provider_id, remote_vector_store_id);
    CREATE INDEX IF NOT EXISTS idx_provider_vector_stores_last_used
      ON provider_vector_stores(last_used_at DESC);

    CREATE INDEX IF NOT EXISTS idx_provider_vector_store_files_store
      ON provider_vector_store_files(vector_store_record_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_provider_vector_store_files_file
      ON provider_vector_store_files(provider_file_record_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_provider_vector_store_files_remote
      ON provider_vector_store_files(provider_id, remote_vector_store_file_id);
    CREATE INDEX IF NOT EXISTS idx_provider_vector_store_files_last_used
      ON provider_vector_store_files(last_used_at DESC);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_provider_budget_profiles_identity
      ON provider_budget_profiles(provider_id, organization_id, workspace_id, credential_fingerprint);
    CREATE INDEX IF NOT EXISTS idx_provider_budget_profiles_last_observed
      ON provider_budget_profiles(provider_id, last_observed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_provider_budget_profiles_last_resolved
      ON provider_budget_profiles(provider_id, last_resolved_at DESC);

    CREATE INDEX IF NOT EXISTS idx_openai_thread_state_project
      ON openai_thread_state(project_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_openai_thread_state_response
      ON openai_thread_state(last_response_id);
    CREATE INDEX IF NOT EXISTS idx_openai_thread_state_last_used
      ON openai_thread_state(last_used_at DESC);

    CREATE INDEX IF NOT EXISTS idx_openai_background_jobs_status
      ON openai_background_jobs(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_openai_background_jobs_thread_status
      ON openai_background_jobs(thread_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_openai_background_jobs_project_status
      ON openai_background_jobs(project_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_openai_background_jobs_response
      ON openai_background_jobs(remote_response_id);
    CREATE INDEX IF NOT EXISTS idx_openai_background_jobs_message
      ON openai_background_jobs(assistant_message_id);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_terminal_session_archive_session_id
      ON terminal_session_archive(session_id);
    CREATE INDEX IF NOT EXISTS idx_terminal_session_archive_project_closed
      ON terminal_session_archive(project, closed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_terminal_session_archive_project_thread_closed
      ON terminal_session_archive(project, thread_id, closed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_terminal_session_archive_project_payload
      ON terminal_session_archive(project, closed_at DESC)
      WHERE LENGTH(output_tail) > 0;
  `)
}

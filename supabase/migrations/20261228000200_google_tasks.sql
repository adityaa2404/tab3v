-- Google Tasks needs its own consent and server-side credential record.
alter table studydeck_private.google_connections
  drop constraint google_connections_provider_check,
  add constraint google_connections_provider_check check (provider in ('calendar', 'drive', 'tasks'));

alter table studydeck_private.oauth_states
  drop constraint oauth_states_provider_check,
  add constraint oauth_states_provider_check check (provider in ('calendar', 'drive', 'tasks'));

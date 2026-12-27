-- Private integration records are accessible only from the trusted backend.
create function public.studydeck_google(p_owner uuid, p_action text, p_provider text, p_data jsonb default '{}')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  flow studydeck_private.oauth_states;
  connection studydeck_private.google_connections;
begin
  if not exists (select 1 from public.profiles where owner_id = p_owner and active) then
    raise exception 'Inactive account';
  end if;
  if p_action = 'status' then
    return (select coalesce(jsonb_object_agg(provider, status), '{}'::jsonb)
      from studydeck_private.google_connections where owner_id = p_owner);
  elsif p_action = 'begin' then
    delete from studydeck_private.oauth_states where owner_id = p_owner
      and (expires_at <= now() or provider = p_provider);
    insert into studydeck_private.oauth_states
      (state_hash, owner_id, provider, encrypted_pkce_verifier, requested_scopes, expires_at)
      values (p_data->>'hash', p_owner, p_provider, decode(p_data->>'verifier','hex'),
        array(select jsonb_array_elements_text(p_data->'scopes')), now() + interval '10 minutes');
  elsif p_action = 'consume' then
    delete from studydeck_private.oauth_states
      where state_hash = p_data->>'hash' and owner_id = p_owner and expires_at > now() and used_at is null
      returning * into flow;
    if not found then return null; end if;
    return jsonb_build_object('provider', flow.provider, 'verifier', encode(flow.encrypted_pkce_verifier,'hex'),
      'scopes', flow.requested_scopes);
  elsif p_action = 'save' then
    insert into studydeck_private.google_connections
      (owner_id, provider, account_id, granted_scopes, encrypted_refresh_token, key_version, status)
      values (p_owner, p_provider, p_data->>'account', array(select jsonb_array_elements_text(p_data->'scopes')),
        decode(p_data->>'token','hex'), 1, 'connected')
    on conflict (owner_id, provider) do update set account_id = excluded.account_id,
      granted_scopes = excluded.granted_scopes, encrypted_refresh_token = excluded.encrypted_refresh_token,
      status = 'connected', key_version = 1, updated_at = now();
  elsif p_action = 'get' then
    select * into connection from studydeck_private.google_connections
      where owner_id = p_owner and provider = p_provider;
    if not found then return null; end if;
    return jsonb_build_object('account', connection.account_id, 'status', connection.status,
      'token', encode(connection.encrypted_refresh_token,'hex'), 'version', connection.key_version);
  elsif p_action = 'expired' then
    update studydeck_private.google_connections set status = 'reauthorize', updated_at = now()
      where owner_id = p_owner and provider = p_provider and encrypted_refresh_token = decode(p_data->>'token','hex');
  elsif p_action = 'disconnect' then
    delete from studydeck_private.oauth_states where owner_id = p_owner and provider = p_provider;
    delete from studydeck_private.google_connections where owner_id = p_owner and provider = p_provider;
    if p_provider = 'calendar' then
      delete from studydeck_private.calendar_cache where owner_id = p_owner;
    end if;
  else
    raise exception 'Unknown Google operation';
  end if;
  return 'true'::jsonb;
end;
$$;
revoke all on function public.studydeck_google(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.studydeck_google(uuid,text,text,jsonb) to service_role;

-- Preserve the existing paired-device checks and payload, replacing the initial static flags.
alter function public.studydeck_device_bootstrap(text) rename to bootstrap_without_google;
revoke all on function public.bootstrap_without_google(text) from public, anon, authenticated, service_role;
create function public.studydeck_device_bootstrap(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  result jsonb := public.bootstrap_without_google(p_token_hash);
begin
  if result is null then return null; end if;
  return jsonb_set(result, '{integrations}', (result->'integrations') ||
    public.studydeck_google((result->>'ownerId')::uuid, 'status', null));
end;
$$;
revoke all on function public.studydeck_device_bootstrap(text) from public, anon, authenticated;
grant execute on function public.studydeck_device_bootstrap(text) to service_role;

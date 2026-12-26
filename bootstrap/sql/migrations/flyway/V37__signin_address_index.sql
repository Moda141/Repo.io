-- Sign-ins are limited per address too (io.repoio.auth.SignInLimits): recent events of one address, without reading the table.
CREATE INDEX auth_event_address_idx ON auth_event(client_address, at) WHERE event = 'signin';

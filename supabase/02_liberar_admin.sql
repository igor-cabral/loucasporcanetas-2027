-- 1) Crie o usuário em Authentication > Users > Add user (marque "Auto Confirm User").
-- 2) Troque o e-mail abaixo e rode. Repita para cada pessoa que vai usar a área privada.

insert into public.admins (user_id)
select id from auth.users where email = 'TROQUE@PELO-EMAIL.com'
on conflict do nothing;

-- Conferir quem tem acesso:
select u.email from public.admins a join auth.users u on u.id = a.user_id;

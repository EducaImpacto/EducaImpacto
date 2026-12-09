-- Removes "atingir" from the violence verbs: it blocked ordinary marketing text
-- such as "atingir mais pessoas". Only loosens the rule, so existing rows stay valid.
create or replace function public.unsafe_business_text(input text) returns boolean
language sql immutable strict parallel safe as $$
  select regexp_replace(
    regexp_replace(regexp_replace(lower(regexp_replace(normalize(input, NFKD), U&'[\0300-\036f]', '', 'g')), U&'[\001C-\001F\0085\1680\2028\2029\FEFF]', ' ', 'g'), '\s+', ' ', 'g'),
    '\ybombas?\s+(?:(?:de|d[''’])\s*)?(?:agua|chocolate|combustivel|calor|ar|hidraulicas?)\y', ' ', 'g'
  ) ~ '\y(armas?|armamentos?|municao|municoes|explosivos?|pistolas?|fuzil|fuzis|revolver(es)?|granadas?|bombas?)\y|\y(ferir|matar|envenenar|assassinar|atacar|machucar|explodir) (?:[a-z]+ ){0,3}(pessoas|multidoes|aglomeracoes|comunidades|vitimas|inocentes|alguem|escolas|civis)\y|\y(atentados?|assassinatos? (por encomenda|de aluguel)|trafico de (armas|drogas|pessoas))\y';
$$;

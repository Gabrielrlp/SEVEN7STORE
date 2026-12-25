// CEP preenche o endereço. Quem não achar o CEP digita normalmente.
document.addEventListener('input', e => {
  if (e.target.name !== 'cep') return;
  const d = e.target.value.replace(/\D/g, '').slice(0, 8);
  e.target.value = d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
});
document.addEventListener('change', async e => {
  if (!e.target.matches('[data-cep]')) return;
  const form = e.target.form, cep = e.target.value.replace(/\D/g, '');
  if (cep.length !== 8) return;
  try {
    const r = await fetch(`/cep/${cep}`);
    if (!r.ok) return;
    const d = await r.json();
    for (const campo of ['rua', 'bairro', 'cidade', 'uf']) if (d[campo]) form.elements[campo].value = d[campo];
    form.elements[d.rua ? 'numero' : 'rua'].focus();
  } catch { /* sem conexão: a pessoa preenche */ }
});

const maxBytes = 18 * 1024 * 1024
export async function exchange(request,password,transport = fetch) {
  if (password.length<12) throw Error('Choisis une phrase secrète de 12 caractères minimum.')
  const session = await transport('/api/session',{cache:'no-store'}).then(r=>r.ok ? r.json() : null).catch(()=>null)
  if (!session?.authenticated || !session.queue) throw Error('Connecte-toi au studio avec le stockage privé activé, ou utilise le transfert par fichier.')
  const current = await transport('/api/sales',{cache:'no-store'})
  const absent = current.status===404
  if (!current.ok && !absent) throw Error('Lecture du coffre impossible ('+current.status+').')
  const headers = {'Content-Type':'application/octet-stream'}
  let report
  if (absent) {
    if (!(await request('meta')).count) throw Error('Aucun coffre distant. Importe des ventes sur le premier appareil avant le transfert.')
    headers['If-None-Match'] = '*'
  }
  else {
    const tag = current.headers.get('etag')
    if (!tag) throw Error('Version distante inconnue. Aucun envoi effectué.')
    headers['If-Match'] = tag
    const blob = await current.blob()
    if (blob.size > maxBytes) throw Error('Le coffre dépasse 18 Mo.')
    const result = await request('import', {password,cloud:true,files:[new File([blob],'japannn.rayro')]})
    report = result.report
    if (report.errors.length) throw Error(report.errors[0])
    if (report.duplicates+report.added+report.updated===result.stats.count && !report.needsUpload && !report.updated)
      return {uploaded:false,added:report.added}
  }
  const body = await request('backup',{password})
  if (body.size > maxBytes) throw Error('Le coffre dépasse 18 Mo. Utilise le transfert par fichier.')
  const response = await transport('/api/sales',{method:'PUT',body,headers})
  if (response.status===409 || response.status===412) throw Error('Le coffre a changé. Réessaie dans une minute pour fusionner les ventes.')
  if (!response.ok) throw Error('Envoi du coffre impossible ('+response.status+').')
  return {uploaded:true,added:report?.added ?? 0}
}

// Library and pre-registry files have no media_registry entry. Keep them
// compatible. All newly uploaded UUIDs are tied to the originating group.
export function attachmentKinds(sql: SqlStorage, group: string, ids: string[]) {
  return sql
    .exec<{ id: string; kind: string }>(
      'SELECT b.id,b.kind FROM blobs b LEFT JOIN media_registry m ON m.id=b.id ' +
        'WHERE (m.g IS NULL OR m.g=?) AND b.id IN (' +
        ids.map(() => '?').join(',') +
        ')',
      group,
      ...ids,
    )
    .toArray()
}

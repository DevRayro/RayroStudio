import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { inspectReports, nextRows, overlapping } from '../app/reportFiles'
import { parseData } from '../shared/sales'
import type { Sale } from '../shared/model'
const group = '25'
const name = 'Sales_Group25_2024-06.csv'
const table =
  'Id,Buyer User Id,Date and Time,Location,Location Id,Universe Id,Universe,Asset Id,Asset Name,Asset Type,Hold Status,Revenue,Price\n'
const row = '98,662,2024-06-01T10:00:00Z,Game,456,543,City,78,Mask,FaceAccessory,Held,22,56\n'
const csv = table + row
const raw = (s = csv, n = name) => new File([s], n, { type: 'text/csv' })
const archive = (files: Record<string, string>, filename = 'test.zip') =>
  new File(
    [new Uint8Array(zipSync(Object.fromEntries(Object.entries(files).map(([n, s]) => [n, strToU8(s)]))))],
    filename,
    { type: 'application/zip' },
  )
describe('sale import review', () => {
  it('validates every line in every file first, including inner names and owner columns', async () => {
    const other = 'Sales_Group26_2024-06.csv'
    await expect(inspectReports([raw(), archive({ [other]: csv })], group)).rejects.toThrow(
      /2 sur 2.*autre groupe/,
    )
    await expect(inspectReports([raw(), archive({ [name]: csv }, other + '.zip')], group)).rejects.toThrow(
      /autre groupe/,
    )
    await expect(inspectReports([raw(), raw('x,y\n1,foo', 'bad.csv')], group)).rejects.toThrow(
      /2 sur 2.*Ligne 2/,
    )
    await expect(inspectReports([raw('Seller Group Id,' + table + '99,' + row)], group)).rejects.toThrow(
      /autre groupe/,
    )
    await expect(inspectReports([raw(csv.replace('2024-06', '2024-07'))], group)).rejects.toThrow(/dates/)
    await expect(inspectReports([raw('not zip', 'bad.zip')], group)).rejects.toThrow(/Archive/)
  })
  it('deduplicates byte-identical copies across ZIPs, ignores cancellations and preserves the monthly proof', async () => {
    const inner = csv + row.replace('Held', 'Cancelled').replace('98,', '99,')
    const { docs, repetitions } = await inspectReports(
      [raw(inner), archive({ ['data/' + name]: inner, '__MACOSX/file.csv': 'skip', 'readme.txt': 'test' })],
      group,
    )
    expect(repetitions).toEqual(1)
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({
      identified: true,
      month: '2024-06',
      from: '2024-06-01',
      until: '2024-06-01',
      count: 1,
      locations: 1,
      known: 1,
      net: 22,
      proof: { month: '2024-06' },
    })
    expect(docs[0].rows[0]).toMatchObject({ source: 'Jeu', location: '456', game: 'City' })
    const suite = (
      await inspectReports(
        [
          raw(inner),
          raw(csv, 'Sales_Group25_2024-06 (2).csv'),
          raw(csv.replace('2024-06', '2024-07'), 'Sales_Group25_2024-07.csv'),
        ],
        group,
      )
    ).docs
    expect([...overlapping(suite)]).toEqual(['2024-06'])
    expect(overlapping(suite.slice(1)).size).toEqual(0)
  })
  it('rejects credentials, malformed JSON and metadata for other groups without exposing raw inputs', async () => {
    const body = {
      data: [
        {
          created: '2024-06-11T00:00:00Z',
          agent: { id: 123 },
          details: { id: 456, name: 'mask' },
          currency: { amount: 4 },
          secret: 'omit me',
        },
      ],
    }
    const submit = (input: unknown) => inspectReports([raw(JSON.stringify(input), 'input.json')], group)
    const { docs } = await submit(body)
    expect(docs[0].identified).toBe(false)
    expect(docs[0].proof).toBeUndefined()
    expect(JSON.stringify(docs)).not.toContain('omit me')
    await expect(submit({ ...body, groupId: 42 })).rejects.toThrow(/autre groupe/)
    await expect(submit({ data: [{ ...body.data[0], groupId: '42' }] })).rejects.toThrow(/autre groupe/)
    await expect(submit({ ...body, unexpected: '.ROBLOSECURITY' })).rejects.toThrow(/secret/)
    await expect(submit({ data: [] })).rejects.toThrow(/aucune vente/)
    await expect(submit([null])).rejects.toThrow(/Transaction 1/)
    await expect(inspectReports([raw('{"private": invalid', 'x.json')], group)).rejects.toThrow(
      /JSON des transactions est illisible/,
    )
    expect(() => parseData('x.zip', strToU8(''), group)).toThrow()
  })
  it('keeps bounded chunks under the byte limit including escaped Unicode and respects offsets', () => {
    const rows = Array.from(
      { length: 840 },
      (_, i) =>
        ({
          id: String(i),
          name: '\u0000'.repeat(180),
          kind: '✧'.repeat(60),
          game: '\u0000'.repeat(140),
          item: '1',
          at: 10,
          extra: 'a'.repeat(220),
        }) as unknown as Sale,
    )
    const confirmed: Sale[] = []
    while (confirmed.length < rows.length) {
      const chunk = nextRows(rows, confirmed.length)
      expect(chunk.length).toBeGreaterThan(0)
      expect(chunk.length).toBeLessThanOrEqual(400)
      expect(new TextEncoder().encode(JSON.stringify(chunk)).byteLength).toBeLessThanOrEqual(880000)
      confirmed.push(...chunk)
    }
    expect(confirmed).toEqual(rows)
  })
})

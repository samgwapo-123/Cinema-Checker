import test from 'node:test'
import assert from 'node:assert/strict'
import {parseReport} from '../src/printout.ts'
import {calculate,money,ticketCount} from '../src/domain.ts'
const price={price:250,sr_discount:20,pwd_discount:20}
const sample=`Not for encoding 123
27/12/2026
12:45 0044 REG SC20 200.00 1 200.00
0066 REG PWD20 200.00 2 400.00
0099 REG 250.00 3 750.00
0030 REG Guest Pass 0.00 3 0.00
17:00 0099 REG 250.00 4 1,000.00
0030 REG Guest Pass 10.00 2 20.00
0030 REG Guest Pass 0.00 1 0.00
Day Total 16 2,370.00 215.45 2,154.55
Total for Film this Screen 16 2,370.00 215.45 2,154.55`
test('aggregate by category and price, ignore unrelated text and repeated totals',()=>{
 const d=parseReport(sample,price)
 assert.equal(d.screens,2)
 assert.equal(d.r,7)
 assert.deepEqual(d.specials.map(x=>[x.name,x.qty,x.price]),[['Guest Pass',4,0],['Guest Pass',2,10]])
 assert.equal(ticketCount(d),16)
 assert.equal(money(calculate({...price,...d}).gross),'2,370.00')
 assert.equal(d.printedNet,2154.55)
})
test('only correct an ambiguous count if the row and both day totals agree',()=>{
 const misread=sample.replace('3 750.00','2 750.00')
 assert.equal(parseReport(misread,price).r,7)
 assert.equal(parseReport(misread.replace('2,370.00','2,380.00'),price).r,6)
 assert.equal(parseReport(sample+'\n'+sample,price),null)
 assert.equal(parseReport('No ticket table',price),null)
})

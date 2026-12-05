import { describe, expect, it } from 'vitest'
import { transferRowParts } from '../transferRow'
import type { Account, Profile, Transaction } from '../../types/models'

function account(id: string, ownerId: string): Account {
  return {
    id,
    ownerId,
    name: id,
    type: 'regular',
    currency: 'UAH',
    icon: 'mdiWallet',
    color: '#2a78d6',
    initialBalance: 0,
    includeInTotal: true,
    archived: false,
    order: 0,
    createdAt: 0,
  }
}

function profile(uid: string): Profile {
  return { uid, email: '', displayName: uid, photoURL: null, color: '#2a78d6', role: 'member', isActive: true, createdAt: 0 }
}

const accounts = [account('alexCard', 'alex'), account('alexSavings', 'alex'), account('olenaCard', 'olena')]
const profiles = [profile('alex'), profile('olena')]
const accountById = (id: string | undefined) => accounts.find((a) => a.id === id)
const profileById = (uid: string | undefined) => profiles.find((p) => p.uid === uid)

function transfer(accountId: string, toAccountId: string, ownerId: string, counterparty?: string): Transaction {
  return {
    id: 't1',
    ownerId,
    participantIds: counterparty ? [ownerId, counterparty] : [ownerId],
    type: 'transfer',
    date: 0,
    accountId,
    toAccountId,
    amount: 100,
    currency: 'UAH',
    createdAt: 0,
    updatedAt: 0,
  }
}

const parts = (tx: Transaction, viewerUid: string | null) => transferRowParts(tx, viewerUid, accountById, profileById)

describe('transferRowParts', () => {
  it('reads a transfer between own accounts like an expense: destination in the title, source below', () => {
    const p = parts(transfer('alexCard', 'alexSavings', 'alex'), 'alex')
    expect(p.title).toEqual({ account: accountById('alexSavings'), person: null })
    expect(p.sub).toEqual({ account: accountById('alexCard'), person: null })
    expect(p.subRole).toBe('from')
    expect(p.sender).toBeNull()
  })

  it('marks the recipient of a transfer sent to another member with their avatar', () => {
    const p = parts(transfer('alexCard', 'olenaCard', 'alex', 'olena'), 'alex')
    expect(p.title).toEqual({ account: accountById('olenaCard'), person: profileById('olena') })
    expect(p.sub.person).toBeNull()
    expect(p.subRole).toBe('from')
  })

  it('reads a transfer received from another member like an income: their account in the title, ours below', () => {
    const p = parts(transfer('olenaCard', 'alexCard', 'olena', 'alex'), 'alex')
    expect(p.title).toEqual({ account: accountById('olenaCard'), person: profileById('olena') })
    expect(p.sub).toEqual({ account: accountById('alexCard'), person: null })
    expect(p.subRole).toBe('to')
    expect(p.sender).toBeNull()
  })

  it('in "all" mode, reads every transfer from its sender and badges them', () => {
    const own = parts(transfer('alexCard', 'alexSavings', 'alex'), null)
    expect(own.sender).toEqual(profileById('alex'))
    expect(own.title).toEqual({ account: accountById('alexSavings'), person: null })
    expect(own.sub).toEqual({ account: accountById('alexCard'), person: null })

    const cross = parts(transfer('olenaCard', 'alexCard', 'olena', 'alex'), null)
    expect(cross.sender).toEqual(profileById('olena'))
    expect(cross.title).toEqual({ account: accountById('alexCard'), person: profileById('alex') })
    expect(cross.sub).toEqual({ account: accountById('olenaCard'), person: null })
    expect(cross.subRole).toBe('from')
  })

  it('leaves a side empty when its account is gone', () => {
    const p = parts(transfer('alexCard', 'deleted', 'alex'), 'alex')
    expect(p.title).toEqual({ account: null, person: null })
  })
})

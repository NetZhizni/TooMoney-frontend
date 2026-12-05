import type { Account, Profile, Transaction } from '../types/models'

/** One account shown on a transfer's row. */
export interface TransferRowSide {
  account: Account | null
  // The account's owner when that is someone other than the row's own
  // person (see transferRowParts): drawn as a small avatar in front of the
  // account name, in place of their name.
  person: Profile | null
}

export interface TransferRowParts {
  // The row's icon and title: the counterparty side, the way an expense
  // shows the category the money went to and an income the one it came from.
  title: TransferRowSide
  // The sub-line: the account on the row's own side.
  sub: TransferRowSide
  // What the sub-line account is to this transfer: its source ("З рахунку")
  // or, on a transfer received from another member, its destination ("На рахунок").
  subRole: 'from' | 'to'
  // Who made the transfer: the corner badge in "all" mode, as on an expense
  // or income there. Null outside that mode, where everything is one person's.
  sender: Profile | null
}

/**
 * How an operations-list row lays out a transfer, from `viewerUid`'s side
 * (`effectiveUid`; null in "view as all", which reads every transfer from its
 * sender's side). A transfer someone else sent the viewer reads like an
 * income: the sender's account in the title, the viewer's own in the
 * sub-line. Every other transfer reads like an expense: where the money went
 * in the title, where it left from in the sub-line.
 */
export function transferRowParts(
  tx: Transaction,
  viewerUid: string | null,
  accountById: (id: string | undefined) => Account | undefined,
  profileById: (uid: string | undefined) => Profile | undefined,
): TransferRowParts {
  const self = viewerUid ?? tx.ownerId
  const side = (id: string | undefined): TransferRowSide => {
    const account = accountById(id) ?? null
    const person = account && account.ownerId !== self ? (profileById(account.ownerId) ?? null) : null
    return { account, person }
  }
  const from = side(tx.accountId)
  const to = side(tx.toAccountId)
  const received = viewerUid !== null && tx.ownerId !== viewerUid
  return {
    title: received ? from : to,
    sub: received ? to : from,
    subRole: received ? 'to' : 'from',
    sender: viewerUid === null ? (profileById(tx.ownerId) ?? null) : null,
  }
}

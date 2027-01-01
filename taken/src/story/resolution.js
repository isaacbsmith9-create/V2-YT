// For each motive: the thing that would actually end it. Saying this to the right person, at the right moment, is the strongest move available.
export const RESOLUTION = {
  debt: { say: 'This is about the debt. There are people who can get you clear of it, and protection from whoever is collecting.', word: 'a way out of the debt', need: 'Find out who {C.first} owes.' },
  coverup: { say: 'It’s already out. There are copies. Holding {V.first} doesn’t keep anything secret any more.', me: 'It’s already out. There are copies. Keeping me here doesn’t keep anything secret any more.', word: 'proof the secret is out', need: 'Find what {V.first} found.' },
  grievance: { say: 'I want to hear it. All of it, on the record, with your name on it. You deserve to be heard.', word: 'a hearing', need: 'Find out who never listened.' },
  leverage: { say: 'The transfer is frozen. Nobody can sign it now. There’s nothing left to trade {V.first} for.', me: 'They’ll have frozen the transfer by now. Nobody can sign it. There’s nothing left to trade me for.', word: 'nothing left to trade', need: 'Find out what {F.first} is being asked to do.' },
  mistake: { say: 'Nobody’s been hurt. It was a robbery that went wrong, and it’s not too late to walk away from it.', word: 'a way back', need: 'Find out what was supposed to happen.' },
  protection: { say: 'We can protect {V.first}. Real custody, real guards. Tell me who’s coming, and {V.they} stays safe.', me: 'If somebody’s coming for me, let the police protect me. Real custody, real guards. You don’t have to do this alone.', word: 'real protection', need: 'Find out who {C.first} is afraid of.' },
};

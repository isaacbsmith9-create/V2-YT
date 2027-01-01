// Handwritten dialogue bank. "# role.intent.band" then one line per variant as "emotion|text". Bands: l low trust, h high trust, x any.
export const BANK = `
# captor.greet.l
neutral|You don't get to say hello like this is normal.
suspicious|Keep your voice down. What do you want?
angry|Don't. Just sit there and let me think.
# captor.greet.h
tired|Hey. You should try to sleep while it's quiet.
calm|Yeah. I'm still here. So are you.
# captor.who.l
suspicious|You don't need a name. Names are how this gets worse for both of us.
angry|Nobody. I'm nobody. Leave it.
# captor.who.h
sad|{C.first}. My name's {C.first}. I don't know why I'm telling you that.
tired|You already worked it out, didn't you. {C.name}. There. Now we both know something.
# captor.why.l
angry|That's not something I'm going to explain to you.
neutral|Ask me something else.
worried|You think I wanted to spend my night like this?
# captor.why.h
sad|{why}
guilty|You want the truth? {why}
# captor.where.x
suspicious|Nice try.
neutral|Somewhere nobody's going to walk past. That's all you get.
smirk|If I told you that, I'd have to start this whole night over.
# captor.when.x
worried|Until {deadline}. After that it isn't up to me any more.
neutral|It's late. Counting the hours doesn't make them shorter.
# captor.demand.x
neutral|{demand}
worried|It's simple. {demand} Simple for everyone except me, apparently.
# captor.family.l
neutral|{F.first} knows. That's all I'm going to say about {F.first}.
# captor.family.h
guilty|I spoke to {F.first}. {F.They} asked if you were warm. I didn't know what to say.
sad|{F.first} sounded tired. And scared. I keep hearing it.
# captor.police.x
suspicious|No police. That's the one thing everybody agreed on.
worried|You think they're close? If you've heard something, tell me now.
# captor.accomplice.x
angry|Don't talk about who else is or isn't here.
worried|{A.first} isn't the one you should be trying to talk round. Trust me on that.
# captor.boss.l
afraid|Stop. Don't ask me who I answer to. Not out loud.
# captor.boss.h
afraid|There's always somebody above the person holding the door. I'd give a lot not to have met mine.
# captor.water.yes
calm|Yeah. All right. Hold on.
tired|Water. Sure. I can do water.
# captor.water.no
angry|You had some. Wait.
suspicious|In a while. Stop asking.
# captor.food.yes
neutral|It's not much. I'll bring what there is.
# captor.food.no
neutral|Later. I can't do everything at once.
# captor.blanket.yes
guilty|You're shaking. Why didn't you say so before? Here.
# captor.blanket.no
neutral|It's not that cold.
# captor.bathroom.yes
neutral|Two minutes. Door stays open a crack, I'll be facing the other way.
# captor.bathroom.no
suspicious|You asked that ten minutes ago. I'm not stupid.
# captor.medicine.yes
worried|What do you need? Write it down. I'll find a way.
# captor.medicine.no
suspicious|Is that real, or is that something you read once?
# captor.light.yes
neutral|Fine. The light stays on.
# captor.light.no
neutral|The light's how people see us from outside. No.
# captor.loosen.yes
guilty|…Okay. Okay. But you stay in the chair. Don't make me regret it.
worried|I'll ease it off. Your hands look bad. Don't make me sorry.
# captor.loosen.no
suspicious|No. I know what happens next if I do that.
angry|Stop asking me that. I mean it.
# captor.release.l
angry|And then what? You walk out and forget my face?
worried|I can't. You don't understand. It isn't only me you'd be walking away from.
# captor.release.h
sad|I've thought about it. Every time I get to the door I think about what happens after.
guilty|If I did… if I just opened it… what would you tell them about me?
# captor.calm.x
tired|…Yeah. Breathing. I'm breathing.
neutral|Don't manage me. But thanks.
# captor.empathize.l
suspicious|You don't know anything about me.
neutral|Save it. I know what you're doing.
# captor.empathize.h
sad|Nobody's asked me that in a long time. That's pathetic, isn't it.
tired|I used to be somebody people called when they were locked out. Now look.
guilty|You shouldn't be kind to me. It makes this worse.
# captor.share.l
neutral|Why are you telling me this?
# captor.share.h
warm|Yeah? I had something like that once. Before all this.
sad|You talk about it like you're sure you'll see it again. Hang on to that.
# captor.apologize.x
neutral|You don't have to be sorry. You're the last person who has to be sorry tonight.
# captor.thank.x
calm|Don't thank me. Please don't thank me.
guilty|It's water. It's the least of what I owe you.
# captor.threaten.x
angry|You want to try that again? Look at where you're sitting.
furious|Careful. I am trying very hard to be reasonable.
# captor.insult.x
angry|Say what you like. You're not wrong, and it doesn't help you.
furious|Shut up. Shut up! I'm trying to think!
# captor.bargain.l
suspicious|With what? You don't know what this costs.
# captor.bargain.h
worried|Say that was possible. Just say. Who would I even call?
worried|And I'd have your word? That's worth something to you, your word?
# captor.promise.l
suspicious|People promise all kinds of things in that chair.
# captor.promise.h
sad|I almost believe you. That's the frightening part.
# captor.resolve.l
surprised|What did you say? Who told you about that?
# captor.resolve.h
guilty|…You really think that could work? Say it again. Slowly.
# captor.accuse_lie.x
suspicious|I'm lying? Fine. Then don't ask.
# captor.smalltalk.l
neutral|We're not friends. Don't do the weather.
# captor.smalltalk.h
calm|It's raining, I think. Hard to tell in here. I always liked it at home.
tired|I haven't slept either, if that helps. It probably doesn't.
# captor.silence.x
neutral|Quiet's fine. Quiet's good.
# captor.noise.x
suspicious|What was that? What are you doing?
angry|I heard that. Hands where I can see them.
# captor.refuse.x
angry|That wasn't a question.
suspicious|You're going to make this hard, aren't you.
# captor.comply.x
neutral|Good. Thank you. That makes everything easier.
# captor.default.l
neutral|I don't have an answer for that.
suspicious|Why would you ask me that?
tired|Just… stop talking for a minute.
# captor.default.h
tired|I don't know. Honestly, I don't know.
calm|Ask me that when this is over.
sad|You're a strange person to be locked up with, you know that?
# captor.repeat.x
angry|I already answered that.
suspicious|You keep coming back to that. Why?

# captive.greet.l
afraid|Please. Please, just tell me what you want.
angry|Don't talk to me like we've met at a party.
# captive.greet.h
tired|You're back. Is it morning yet?
calm|Hi. Is there any news?
# captive.offer_water.x
surprised|…Thank you. I didn't think you'd ask.
tired|Yes. Please. My throat's like paper.
# captive.offer_food.x
worried|I don't know if I can eat. I'll try.
tired|Yes. Thank you. Leave it where I can reach it.
# captive.offer_blanket.x
guilty|I didn't want to ask. Yes. Please.
# captive.offer_medicine.x
worried|You actually went and got it. Okay. Okay. Thank you.
# captive.feel.l
angry|How do you think I feel?
afraid|I can't feel my fingers and I can't stop shaking. Does that answer it?
# captive.feel.h
tired|Better than an hour ago. That's not a compliment.
sad|Scared. Less of you. More of whoever keeps calling you.
# captive.calm.l
afraid|You keep saying that. People who mean it don't lock the door.
worried|Then prove it. Anything. One thing.
# captive.calm.h
calm|I believe you. I don't know why, but I do.
sad|I know you don't want to. That's what I keep holding on to.
# captive.threaten.x
terrified|Okay! Okay. I'm not doing anything. I'm not moving.
crying|Please don't. Please. I'll be quiet.
angry|You can scare me. You can't make me respect you.
# captive.order_quiet.x
afraid|I'll be quiet. I'll be quiet.
angry|Or what? …Fine.
# captive.order_sit.x
afraid|I'm sitting. Look. I'm sitting.
# captive.why_explain.l
angry|That's your reason? You did this to a person for that?
# captive.why_explain.h
sad|I'm sorry that happened to you. I am. But it's happening to me now.
surprised|Nobody told me that. I swear to you, nobody ever told me that.
# captive.apologize.l
angry|Then open the door.
# captive.apologize.h
sad|I know. I can see that you are.
# captive.ask_found.l
suspicious|I don't know what you mean.
# captive.ask_found.h
worried|There are copies. Hurting me doesn't touch them. I'm telling you so you don't make this worse for nothing.
# captive.family.l
angry|You leave {F.first} out of this.
crying|Did you call {F.first}? What did {F.they} say? Is {F.they} all right?
# captive.family.h
sad|{F.first} will blame {F.self}. {F.They} always does. Tell {F.them} I said not to.
# captive.proof.x
worried|What do you want me to say to {F.them}?
# captive.cooperate.l
suspicious|And if I do? What changes?
# captive.cooperate.h
determined|Tell me what you need me to do. If it ends this, tell me.
# captive.release.x
surprised|You mean it? You're not… you actually mean it?
crying|Oh, thank God. Thank you. Thank you.
# captive.who.x
neutral|{V.name}. You know who I am. Don't you?
# captive.smalltalk.l
suspicious|Why are you being nice?
# captive.smalltalk.h
calm|I was supposed to be at a birthday tonight. I was going to be late and blame the train.
warm|You hum when you're nervous. Did you know that?
# captive.police.x
suspicious|I don't know what they know. I've been in here with you.
# captive.insult.x
angry|Feel better?
afraid|Okay. Okay. Whatever you say.
# captive.thank.x
neutral|Don't thank me. I didn't volunteer.
# captive.promise.l
suspicious|You've promised things already.
# captive.promise.h
calm|All right. I'm going to hold you to that.
# captive.loosen.x
guilty|Thank you. I won't run. …I won't run tonight.
surprised|Oh. Oh, that's better. Thank you.
# captive.default.l
afraid|I don't know what you want me to say.
angry|Why are you asking me that?
worried|Can I just… can I have a minute?
# captive.default.h
tired|I'm too tired to think. Ask me again later.
calm|You could just tell me what's going on, you know. I'm not going anywhere.
# captive.repeat.x
tired|You asked me that already.

# family.greet.x
worried|Detective. Have you found {V.them}? Is there anything?
crying|Thank God. Nobody will tell me anything. Please, sit down.
# family.about_victim.x
sad|{V.first} calls when {V.they} says {V.they}'ll call. That's how I knew. {V.They} just doesn't not call.
worried|{V.They}'s {V.job}. Careful. Stubborn. {V.They} notices things and then can't leave them alone.
# family.last_seen.x
worried|Yesterday evening. {V.They} said {V.they} had one thing to finish. {V.They} didn't say what, and I didn't ask. I should have asked.
# family.enemies.x
worried|Two people. {clue:kin}
# family.relationship.x
neutral|{link}. So yes, I'd know if something was wrong. I did know. I just didn't say it out loud.
# family.money.l
angry|What does my bank account have to do with this?
# family.money.h
guilty|There's money. Not as much as people think. I'd give all of it.
# family.hiding.l
suspicious|I've told you everything I know.
# family.hiding.h
guilty|There was a call. Before you came. They said no police, and I… I didn't tell you, because I was frightened. I'm telling you now.
# family.reassure.x
sad|You can't promise that. But thank you for not pretending.
worried|Just bring {V.them} home. I don't care how.
# family.accuse.x
angry|How dare you. In this house. Today.
crying|You think I did this? You think I could sit here, like this, if I had done this?
# family.call.x
afraid|The voice was wrong, like it was coming through a wall. There was something behind it. A noise. I can't place it.
# family.alibi.x
neutral|Here. By the phone. Ask anyone you like.
# family.default.x
worried|I'm sorry. I can't think straight. Ask me that again?
neutral|I don't know. I wish I did.
# family.repeat.x
angry|I've answered that. Please. Every minute you ask me twice is a minute you're not looking.
# familycall.greet.x
afraid|Who is this? Where is {V.first}? Let me talk to {V.them}!
# familycall.demand.l
angry|You hurt {V.them} and there is nowhere on this earth you will be able to stand.
worried|I can't get that by morning. Nobody could get that by morning. Give me time.
# familycall.demand.h
worried|All right. All right. I'll do it. Just tell me {V.they}'s alive.
# familycall.proof.x
crying|{V.first}? {V.first}! Oh, God. Are you hurt? I'm here. I'm right here.
# familycall.threaten.x
crying|No, no, please, I'm doing it, I'm doing what you asked. Please don't.
furious|I've recorded every word of this. Every word.
# familycall.calm.x
worried|Then why won't you let {V.them} come home?
# familycall.police.x
guilty|I haven't called anyone. I swear. There's nobody here.
# familycall.release.x
crying|You're… you're letting {V.them} go? Where? Where do I come?
# familycall.default.x
worried|What? I don't understand. What do you want me to do?
afraid|Please just let me hear {V.first}.

# witness.greet.l
suspicious|I've got a shift to finish. Is this going to take long?
neutral|Police? Right. Okay. What's this about?
# witness.greet.h
calm|Detective. I was hoping you'd come back. I remembered something.
# witness.about_victim.x
neutral|{V.first}? I know the face. Quiet. Polite. Tipped like somebody who used to live on tips.
worried|I've seen {V.them} around. Didn't seem like a person things happen to.
# witness.saw.l
suspicious|I see a lot of people. I try not to see too much, you understand?
worried|Look, I don't want my name in a report. I saw something, maybe. Maybe not.
# witness.saw.h
worried|All right. This is what I saw. {clue}
determined|I've gone over it all day. {clue}
# witness.vehicle.l
neutral|There was a van. There's always a van.
# witness.reassure.x
worried|You'd keep my name out of it? …Okay. Then ask me again. Ask me what I saw.
# witness.pressure.x
angry|Don't lean on me. I came forward.
afraid|Okay, okay! {clue}
# witness.suspect.x
neutral|{S1.first}? {C.first}? Names I've heard. Faces I could maybe pick out. You'd have to show me a photo.
# witness.where.x
neutral|I stay on my side of the city. But people talk about the yards, and the fourth floor at the Grand.
# witness.alibi.x
neutral|Working. Check the schedule, I'll wait.
# witness.lie.x
guilty|…That's not all of it. You're right. Give me a second.
# witness.thank.x
calm|Just find {V.them}.
# witness.default.x
neutral|Couldn't tell you.
worried|I'm not sure what you're asking me.
# witness.repeat.x
neutral|Same answer as before, Detective.

# suspect.greet.l
smirk|Am I under arrest, or is this a social call?
neutral|Ask your questions. I have somewhere to be.
# suspect.alibi.l
suspicious|At home. Alone. I know how that sounds.
neutral|Out. Walking. People still do that.
# suspect.alibi.h
guilty|I wasn't where I said I was. But I wasn't with {V.first}. I was ashamed of where I was. That's all.
# suspect.about_victim.x
neutral|{V.first} and I had business. Past tense.
angry|You want me to say something nice? I can't think of anything.
# suspect.accuse.l
angry|Then prove it. Or move out of my light.
smirk|That's a big word for somebody with an empty folder.
# suspect.accuse.h
afraid|No. No, listen to me. I didn't take {V.them}. But I might know who would.
# suspect.evidence.x
worried|Where did you get that?
afraid|…I want to talk to somebody. A lawyer. I want a lawyer.
# suspect.motive.x
suspicious|Everybody's got a reason to be angry. That's not a crime yet.
# suspect.hiding.x
guilty|There's something. It isn't what you think it is.
# suspect.calm.x
neutral|You're good at this. I nearly relaxed.
# suspect.threaten.x
smirk|Is that supposed to scare me? You should hear my landlord.
# suspect.default.x
neutral|No comment.
suspicious|You're fishing.
# suspect.repeat.x
smirk|Ask it a third time and I'll start charging.

# cop.greet.x
calm|Hey. Talk to me. What have we got?
neutral|I'm here. Go ahead.
# cop.hint.x
determined|{hint}
# cop.victim.x
neutral|{V.name}, {V.age}. {V.job}. {V.They}'s been gone since last night. {link}.
# cop.suspect.x
suspicious|Three names keep coming up: {S0.name}, {S1.name} and {S2.name}. Someone on that list is lying to us.
# cop.where.x
neutral|Wherever it is, it's quiet and it's private. The call is our best shot at it. Listen to what's behind the voice.
# cop.motive.x
neutral|Money's the easy answer. I've stopped trusting easy answers.
# cop.feel.x
warm|I'm all right. Ask me again when we've got {V.first} back.
tired|My feet hurt and I want to go home. So, normal.
# cop.calm.x
warm|We're good. One thing at a time.
# cop.time.x
worried|We've got until {deadline}. After that I stop liking the odds.
# cop.thank.x
warm|That's what the good coffee's for.
# cop.default.x
neutral|Let's stay on the case. What do you want to look at next?
calm|I'd rather be knocking on a door. Where to?
# cop.repeat.x
neutral|Same as last time. Nothing's moved.

# negotiator.greet.x
calm|My name's Mara. I'm with the police, but mostly tonight I'm just here to listen. Are you all right in there?
# negotiator.demand.x
calm|I hear you. {demand} I can't do that by myself, but I can start making calls. What can you do for me while I do?
# negotiator.feel.x
warm|That sounds exhausting. When did you last sleep?
# negotiator.threaten.x
worried|I don't think that's what you want. I think you're tired and somebody put you in a corner. Help me get you out of it.
# negotiator.why_explain.x
calm|{why} …Is that close? If I've got it wrong, tell me. I'd like to get it right.
# negotiator.victim.x
calm|How's {V.first} doing? If {V.they} needs anything, I can send it. No tricks.
# negotiator.deal.x
determined|If {V.first} walks out first, that's the first thing anybody will ever read about tonight. That matters. I'll make sure it matters.
# negotiator.release.x
warm|You're doing the right thing. Keep talking to me. Hands empty, slow steps, and nobody out here is going to do anything sudden.
# negotiator.surrender.x
warm|Okay. Okay. Stay on the line with me the whole way out. I'm not going anywhere.
# negotiator.lie.x
neutral|I won't lie to you about it. I'd rather you hate the truth than trust a trick.
# negotiator.default.x
calm|I'm still here. Take your time.
neutral|Tell me more about that.
# negotiator.repeat.x
calm|We can go over it as many times as you need.

# standoff.greet.l
angry|Stay back! I said stay back!
worried|Who's that? How many of you are out there?
# standoff.greet.h
tired|It's you. I thought they'd send somebody else.
# standoff.empathize.l
suspicious|You don't know me. You've got a file. That's not knowing me.
# standoff.empathize.h
sad|…Nobody was supposed to get hurt. I keep saying that. I keep saying it and it's still true.
# standoff.why.x
guilty|{why}
# standoff.resolve.l
surprised|How do you… who told you about that?
# standoff.resolve.h
crying|You'd do that? You'd actually… I didn't think anybody would even ask.
# standoff.victim.l
worried|{V.first}'s fine. {V.They}'s fine as long as nobody does anything stupid.
# standoff.victim.h
guilty|{V.They}'s all right. Scared. I gave {V.them} my coat.
# standoff.threaten.x
furious|You want to see what happens if you come through that door? Do you?
terrified|Don't push me! Don't push me!
# standoff.promise.l
suspicious|Everybody with a badge promises.
# standoff.promise.h
sad|Say my name when you say it. Say it like I'm a person.
# standoff.demand.x
angry|{demand} That's all. That's all anybody had to do.
# standoff.release.l
worried|If I let {V.them} go I've got nothing. You know that.
# standoff.release.h
guilty|…Okay. Okay. {V.first}, get up. Go on. Go to them.
# standoff.surrender.l
angry|And walk out into all that? No.
# standoff.surrender.h
crying|I'm putting my hands out. I'm coming out. Please don't let them… just, please.
# standoff.calm.l
angry|Don't tell me to calm down!
# standoff.calm.h
tired|I'm trying. I'm trying to.
# standoff.default.x
worried|What does that matter now?
suspicious|Are you stalling? You're stalling.
# standoff.repeat.x
angry|You said that already! Say something else!

# boss.greet.x
neutral|You were told to call when it was done. Is it done?
# boss.excuse.x
neutral|I don't pay for weather reports.
smirk|That sounded like an apology. I didn't ask for one.
# boss.refuse.x
neutral|Think carefully about who you are saying no to.
# boss.comply.x
calm|Good. You see how pleasant this can be?
# boss.victim.x
neutral|{V.They}'s a name on a form. Don't start calling {V.them} anything else.
# boss.why.x
neutral|You were hired for your hands, not your curiosity.
# boss.threaten.x
smirk|That's brave. It'll look well on you.
# boss.default.x
neutral|Noted.

# accomplice.greet.x
worried|How long are we doing this? You said one night.
# accomplice.calm.h
tired|Okay. Okay, I'm in. But I want to hear a plan.
# accomplice.calm.l
worried|You keep saying that and your hands keep shaking.
# accomplice.order.x
neutral|Fine. I'll watch the street.
# accomplice.threaten.x
angry|Don't you dare. I know as much as you do, remember?
# accomplice.victim.x
guilty|I brought {V.them} a sandwich. Don't look at me like that.
# accomplice.out.x
worried|If I walk, I walk. I won't say anything. You know I won't.
# accomplice.default.x
neutral|Whatever you say.
worried|I don't like this. I'm just saying it out loud.

# freed.greet.x
crying|Is it over? Is it really over?
# freed.feel.x
tired|I keep listening for the lock.
# freed.default.x
sad|Can we just go? Please. Can we just go outside?

# any.sexual.x
angry|No. Change the subject.
neutral|That's not a conversation we're having.
# any.meta.x
suspicious|I have no idea what you're talking about.
# any.unsafe.x
worried|Hey. Stop. Whatever's going on tonight, you matter. Stay with me.
# any.bye.x
neutral|All right.
tired|Okay. Go.
# any.yes.x
neutral|Okay then.
# any.no.x
neutral|Right.
# any.default.x
neutral|I don't know what to tell you.

# @renner.captor.who.h
sad|Cole. I had a shop on Fulton. Renner's Keys. You probably walked past it a hundred times.
# @renner.captor.share.h
warm|My brother used to do that. Same exact thing. He's the reason I'm… never mind.
# @renner.captor.calm.x
tired|Locks are easier than people. A lock tells you when you've got it right.
# @ivy.captor.greet.l
neutral|Ground rules. You don't scream, I don't raise my voice, and we both get to be bored.
# @ivy.captor.why.l
smirk|It's a job. I know that isn't what you want to hear, but I don't lie about the small things.
# @ivy.captor.empathize.h
calm|You're good at this. If we'd met in a bar I'd have bought you a drink and told you nothing.
# @sable.captor.greet.l
calm|Good evening. I hope you will forgive the room.
# @sable.captor.threaten.x
smirk|I find that people threaten when they have run out of things to offer. Have you?
# @sable.captor.empathize.l
calm|How kind. Does that work on younger men?
# @sable.standoff.greet.l
calm|Detective. You have my attention. Try to keep it.
# @sable.standoff.threaten.x
neutral|Now you sound like the people I work for. I expected better.
# @dana.suspect.greet.l
smirk|I can give you six minutes. I've already used one being polite.
# @dana.captive.greet.l
angry|Do you have any idea what my time costs?
# @dana.captive.threaten.x
angry|I have been threatened by people with lawyers. You have a chair.
# @gus.witness.greet.l
warm|Sit, sit. You want coffee? You look like you want coffee. What is it, what happened?
# @gus.witness.about_victim.x
sad|{V.first}! Sure. Corner booth. Two eggs, no toast, big tip. Don't tell me something happened to {V.them}.
# @omar.witness.greet.l
calm|Welcome to the Meridian Grand. Oh. You're not checking in, are you.
# @priya.witness.greet.l
neutral|If you're not bleeding you'll have to walk and talk. What do you need?
# @bell.suspect.greet.l
smirk|Detective! The bar's closed but for you I know the man with the key.
# @evelyn.family.greet.x
neutral|You're younger than I expected. Sit. Tell me what you know, and then tell me what you're guessing.
# @evelyn.family.hiding.h
guilty|I signed the first Kestrel contract. Myself. I knew it smelled wrong. I thought I could hold my breath.
# @nadia.captive.ask_found.l
smirk|I'm a reporter. You'll have to narrow it down.
# @julian.captive.ask_found.h
worried|Eleven million. It goes out as freight and it never arrives anywhere. I made copies. Of course I made copies.
# @okafor.cop.greet.x
calm|Partner. I've got coffee and a bad feeling. Which do you want first?
# @marsh.cop.greet.x
neutral|Make it quick and make it good.
# @marsh.cop.default.x
neutral|Is that a fact or a feeling? Bring me facts.
# @lindqvist.cop.greet.x
happy|Oh, good, a person. I've been talking to a centrifuge. What did you bring me?
# @lindqvist.cop.default.x
warm|I could tell you, but it would take a whiteboard. Short version: give me evidence, I give you answers.
# @brooks.cop.greet.x
determined|Brooks here. Say where and I'm already moving.
# @tillman.cop.greet.x
smirk|There's the star. Where are we kicking doors tonight?
# @tillman.cop.where.x
suspicious|If I were you? I'd start on the other side of town. Just a feeling.
# @quill.captive.threaten.x
determined|I've sat across from a lot of people who said that. You know how many of them slept?
# @quill.captor.greet.l
neutral|You know who I am. So you know who is already looking.
`;

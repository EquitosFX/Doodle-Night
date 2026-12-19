/* Doodle Night: built-in family-friendly word bank (UK English) and guess matching. */
(function (global) {
  'use strict';

  function list(s) { return s.split(',').map((w) => w.trim()).filter(Boolean); }

  const WORDS = {
    easy: list(`apple, banana, cat, dog, fish, bird, house, tree, sun, moon, star, car, bus, train, boat,
      ball, book, chair, table, bed, cup, hat, shoe, sock, cake, egg, pizza, flower, cloud, rain,
      snowman, duck, cow, pig, sheep, horse, frog, snake, spider, bee, butterfly, owl, mouse, lion,
      tiger, elephant, giraffe, monkey, bear, rabbit, shark, whale, crab, snail, worm, ant, ladder,
      door, window, key, lock, clock, phone, television, lamp, candle, kite, balloon, drum, guitar,
      bell, crown, ring, glasses, umbrella, rainbow, mountain, island, beach, river, bridge, castle,
      rocket, robot, ghost, heart, smile, hand, foot, eye, nose, ear, mouth, tooth, hair, banana split,
      carrot, grapes, lemon, orange, pear, strawberry, cherry, ice cream, lolly, biscuit, sandwich,
      bread, cheese, sausage, chips, burger, hot dog, doughnut, cookie, teapot, spoon, fork, knife,
      plate, bowl, bucket, spade, sandcastle, flag, tent, fire, leaf, mushroom, cactus, pumpkin,
      football, bicycle, skateboard, scooter, aeroplane, helicopter, tractor, lorry, van, taxi,
      igloo, penguin, dinosaur, dragon, unicorn, mermaid, pirate, king, queen, baby, clown,
      sunglasses, scarf, glove, jumper, trousers, dress, boots, backpack, pencil, crayon, scissors,
      envelope, present, sweets, toothbrush, bath, toilet, sofa, fridge, oven, kettle, toaster`),
    medium: list(`astronaut, volcano, lighthouse, waterfall, windmill, treasure, compass, telescope,
      microscope, magnet, battery, lightbulb, campfire, fireworks, snowflake, tornado, lightning,
      thunder, earthquake, desert, jungle, cave, pyramid, statue, fountain, playground, swing,
      slide, trampoline, roller coaster, ferris wheel, circus, magician, wizard, witch, vampire,
      zombie, superhero, knight, ninja, cowboy, chef, doctor, nurse, firefighter, police officer,
      postman, farmer, builder, dentist, teacher, referee, goalkeeper, tennis, golf, bowling,
      fishing, surfing, skiing, swimming, camping, picnic, birthday, wedding, holiday, sleepover,
      haircut, shower, sneeze, yawn, hiccup, snore, juggle, dance, karate, yoga, painting,
      gardening, vacuum, washing machine, hairdryer, alarm clock, remote control, headphones,
      microphone, camera, computer, keyboard, laptop, tablet, video game, joystick, satellite,
      spaceship, alien, planet, comet, submarine, anchor, parachute, hot air balloon, zip wire,
      escalator, lift, traffic light, roundabout, motorway, petrol station, supermarket, hospital,
      library, museum, zoo, farm, airport, train station, cinema, popcorn, spaghetti, pancake,
      fish and chips, roast dinner, cup of tea, birthday cake, smoothie, milkshake, toast,
      cereal, jelly, crisps, chocolate, sushi, taco, barbecue, kebab, octopus, jellyfish, starfish,
      seahorse, flamingo, peacock, parrot, kangaroo, koala, panda, sloth, hedgehog, squirrel,
      fox, badger, bat, hamster, tortoise, crocodile, hippo, zebra, camel, gorilla, polar bear,
      spider web, beehive, nest, scarecrow, wheelbarrow, lawnmower, greenhouse, hammock, sandpit,
      skipping rope, yo-yo, jigsaw, teddy bear, piggy bank, wallet, handbag, suitcase, passport,
      map, globe, calendar, newspaper, letterbox, doorbell, chimney, staircase, attic, garage`),
    hard: list(`gravity, echo, shadow, reflection, invisible, upside down, time travel, black hole,
      solar eclipse, northern lights, global warming, recycling, electricity, wifi, password,
      selfie, hashtag, emoji, podcast, influencer, binge watching, traffic jam, queue, rush hour,
      lie in, Monday morning, bad hair day, homesick, déjà vu, daydream, nightmare, sleepwalking,
      brain freeze, butterflies in stomach, cold shoulder, piece of cake, raining cats and dogs,
      break a leg, couch potato, early bird, night owl, under the weather, elephant in the room,
      stand-up comedy, karaoke, pantomime, quiz night, pub quiz, car boot sale, jumble sale,
      bake off, afternoon tea, full English, Sunday roast, bank holiday, Bonfire Night, Pancake Day,
      Easter egg hunt, Christmas cracker, Boxing Day, new year's resolution, April fool,
      tooth fairy, Father Christmas, Loch Ness monster, Big Ben, Stonehenge, double decker bus,
      red telephone box, black cab, the Queen's guard, tea party, scuba diving, bungee jumping,
      skydiving, rock climbing, marathon, relay race, tug of war, sack race, egg and spoon race,
      hide and seek, musical chairs, pass the parcel, hopscotch, leapfrog, conga line, mosh pit,
      air guitar, moonwalk, the robot dance, high five, thumbs up, facepalm, eye roll, wink,
      blind date, first day at school, job interview, parent's evening, driving test, speed camera,
      parking ticket, sat nav, flat tyre, car wash, self-checkout, online shopping, delivery driver,
      pizza delivery, food coma, hangry, diet, gym membership, personal trainer, treadmill, sauna,
      jacuzzi, sunburn, sunbathing, sandcastle competition, seagull stealing chips, ice cream van,
      penguin waddle, chameleon, hibernation, migration, evolution, fossil, archaeologist,
      detective, fingerprint, alibi, jailbreak, bank robber, haunted house, crystal ball, fortune teller,
      mirror maze, magic carpet, genie, fairy godmother, glass slipper, beanstalk, gingerbread man,
      three little pigs, sleeping beauty, frog prince, knight in shining armour, damsel in distress`)
  };

  // Adult mode: rude, crude and cheeky words for grown-up game nights.
  const ADULT = {
    easy: list(`boobs, bum, willy, fart, poo, wee, knickers, bra, thong, nipple, bottom, belly button,
      toilet roll, condom, beer, wine, shots, hangover, kiss, snog, hickey, love bite, sexy, naked,
      skinny dipping, lingerie, strip, stripper, tequila, vodka, burp, booze, pint, kebab at 3am, pole dance,
      handcuffs, whip, sex, dildo, tits, arse, dick, balls, knob, bollocks, shag, horny, butt plug, lube,
      smooch, flirt, cheeky bum, bikini, mankini, hot tub, sauna, spank, moan, bed,
      cock, cum, jizz, spunk, wank, wanker, tosser, twat, bellend, knobhead, shit, crap, piss, pissed, fanny, minge, muff,
 bush, pubes, todger, ballsack, nutsack, boner, stiffy, bum hole, arsehole, sphincter, skid mark, sex doll, strap-on, nipple clamps,
 gimp, orgy, milf, porn, sperm, erection, scrotum, foreskin, flaps, clunge, wang, schlong, dong, cooch, jugs, melons, baps, norks,
 queef, sharted, bum fluff, cock ring, fleshlight, vagina, penis, testicles, bukkake, blowie, rimming, fingering, horny goat,
 piss up, shitfaced, puke, nob, bum sex, sex swing, spit, slut drop, booty, thrust`),
    medium: list(`walk of shame, one night stand, booty call, morning after, lap dance, strip poker, beer goggles,
      drunk text, dirty dancing, stag do, hen party, sugar daddy, cougar, toy boy, sex toy, vibrator, love handles,
      muffin top, beer belly, camel toe, moose knuckle, builder's bum, wardrobe malfunction, brazilian wax,
      nudist beach, sex on the beach, friends with benefits, threesome, spin the bottle, truth or dare,
      seven minutes in heaven, quickie, kinky, foreplay, orgasm, fake orgasm, bum crack, wedgie, streaker,
      mile high club, pole dancer, chippendales, tinder date, dick pic, nudes, sexting, porn star, blow job,
      hand job, 69, doggy style, missionary, cowgirl, spooning, safe word, gimp suit, nipple tassels,
      edible underwear, fluffy handcuffs, sexy nurse, french kiss, hangover cure, pub crawl, jägerbomb, drinking game,
      golden shower, glory hole, rim job, tea bagging, deep throat, reverse cowgirl, pegging, motorboating, money shot,
 nip slip, brewer's droop, morning glory, shower sex, sex dungeon, sex tape, dogging, peep show, cam girl, onlyfans,
 sugar baby, sloppy seconds, nipple piercing, prince albert, vajazzle, back sack and crack, man boobs, landing strip,
 arse slap, spit roast, circle jerk, crusty sock, follow through, shit yourself, ring sting, curry farts, beer shits,
 pissing in the shower, wet patch, wank bank, love eggs, anal beads, jelly dildo, vibrating knickers, cock pump,
 penis pump, inflatable sex doll, rubber gimp, bondage, gag ball, spanking paddle, sex on a trampoline, quickie in a toilet,
 strip club, stripper pole, bum dial, nudist camp, naked yoga, saggy balls, saggy boobs, hairy bum crack, swamp ass,
 ball sweat, pube on the soap, period pants, porn stash, walk-in wardrobe sex, flashing, mooning, streaking at football`),
    hard: list(`fifty shades of grey, netflix and chill, morning wood, blue balls, the birds and the bees,
      wet dream, premature ejaculation, performance anxiety, erectile dysfunction, walk-in on your parents,
      caught with your pants down, coming out of the closet, the big O, playing hard to get, friend zone,
      third wheel, rebound, ghosting, catfish, booty shaking, twerking, motorboating, teabagging, skinny dipping at midnight,
      sex dungeon, swingers party, open relationship, size matters, below the belt, getting lucky, back door,
      happy ending, wandering hands, sloppy seconds, kiss and tell, shotgun wedding, drunk dial, beer pong,
      body shots, tequila sunrise, puking in a taxi, losing your virginity, the morning after pill, pregnancy test,
      dirty talk, role play, safe sex, glory hole, golden shower, rusty trombone, dutch oven, smelly fart in a lift,
      accidental dick pic to your mum, caught wanking, sex in a public toilet, stuck in the sex swing, shagging in a tent,
 explosive diarrhoea, shit the bed, pissed on the night bus, vomit in the taxi, threesome gone wrong, swingers' car keys,
 caught on the kiss cam, a stag do in amsterdam, red light district, morning after regret, sex noises through the wall,
 the neighbours shagging, a sex toy in your nan's drawer, finding your dad's porn, condom on a cucumber, the clap,
 crabs, a queef in yoga class, a fart during sex, spitting out the shot, hungover sex, an orgy at the office party,
 pulling at a funeral, shagging in the sea, dirty weekend in blackpool, getting off with your ex, sex on the kitchen table,
 a wet fart, shitting in the woods, cock in a box, banana in a condom, a boner on the bus, a wank in the shower,
 premature celebration, fifty shades of brown, the walk of shame home in heels, rolling out of a hedge at 4am`)
  };

  // Themed categories the host can pick from (the general bank is "Everything").
  const cat = (name, e, m, h) => ({ name, easy: list(e), medium: list(m), hard: list(h) });
  const CATEGORIES = {
    animals: cat('Animals',
      `cat, dog, fish, cow, pig, duck, frog, snake, spider, bee, owl, lion, shark, whale, crab, snail, horse, sheep, rabbit, mouse`,
      `octopus, jellyfish, flamingo, peacock, kangaroo, koala, panda, sloth, hedgehog, squirrel, badger, crocodile, hippo, zebra, camel, gorilla, polar bear, penguin, parrot, seahorse`,
      `chameleon, platypus, narwhal, hibernation, migration, pack of wolves, sheepdog trials, bird watching, guinea pig, stick insect, hammerhead shark, bulldog, dachshund, peacock showing off, cat stuck up a tree`),
    food: cat('Food & drink',
      `apple, banana, pizza, cake, egg, cheese, bread, carrot, grapes, lemon, burger, hot dog, chips, cookie, ice cream, sandwich, toast, sausage, cherry, strawberry`,
      `spaghetti, pancake, fish and chips, roast dinner, cup of tea, birthday cake, smoothie, milkshake, sushi, taco, barbecue, kebab, popcorn, cereal, jelly, crisps, doughnut, curry, trifle, scone`,
      `full English, afternoon tea, Sunday roast, cheese board, food fight, chocolate fountain, beans on toast, toad in the hole, bangers and mash, spotted dick, gingerbread house, pick and mix, sausage roll, Yorkshire pudding, Victoria sponge`),
    home: cat('Around the house',
      `chair, table, bed, door, window, key, clock, lamp, cup, spoon, fork, sofa, fridge, oven, kettle, toaster, bath, toilet, mirror, plant`,
      `washing machine, hairdryer, alarm clock, remote control, vacuum, staircase, attic, garage, doorbell, letterbox, chimney, bunk bed, ironing board, laundry basket, dishwasher, bin, radiator, curtains, rug, bookshelf`,
      `spring cleaning, flat pack furniture, leaky tap, power cut, moving house, house party, dirty dishes, odd socks, lost remote, Monday morning alarm, dust bunny, overflowing bin, creaky floorboard, lightbulb moment, burnt toast`),
    fantasy: cat('Fairy tales & fantasy',
      `dragon, unicorn, mermaid, wizard, witch, ghost, castle, crown, king, queen, fairy, giant, troll, wand, pirate, robot, alien, monster, knight, princess`,
      `magic carpet, genie, crystal ball, haunted house, treasure chest, spell book, flying broomstick, cauldron, magic mirror, glass slipper, beanstalk, gingerbread man, sea serpent, werewolf, vampire, zombie, phoenix, centaur, goblin, elf`,
      `three little pigs, sleeping beauty, frog prince, knight in shining armour, damsel in distress, fairy godmother, big bad wolf, pied piper, little red riding hood, the boy who cried wolf, goose that lays golden eggs, enchanted forest, dragon's lair, pot of gold, Loch Ness monster`),
    sport: cat('Sport & hobbies',
      `football, tennis, golf, bowling, fishing, swimming, cycling, skiing, darts, snooker, karate, yoga, chess, kite, skateboard, surfing, boxing, running, rugby, cricket`,
      `goalkeeper, referee, trophy, marathon, trampoline, rock climbing, scuba diving, bungee jumping, skydiving, horse riding, ice skating, gardening, knitting, painting, photography, jigsaw, video game, karaoke, camping, archery`,
      `penalty shootout, offside, hat trick, photo finish, slam dunk, hole in one, relay race, tug of war, egg and spoon race, sack race, Olympic torch, synchronised swimming, extreme ironing, Wimbledon, Grand National`),
    jobs: cat('Jobs & people',
      `doctor, nurse, chef, farmer, builder, teacher, police officer, firefighter, pilot, dentist, baker, clown, artist, singer, postman, astronaut, cowboy, ninja, pirate, judge`,
      `magician, scientist, lifeguard, plumber, hairdresser, vet, librarian, mechanic, lollipop lady, bus driver, DJ, detective, superhero, waiter, cameraman, referee, zookeeper, gardener, tour guide, newsreader`,
      `archaeologist, personal trainer, influencer, stunt double, delivery driver, wedding planner, mad scientist, ventriloquist, fortune teller, bodyguard, bomb disposal, air traffic control, sumo wrestler, street performer, traffic warden`),
    places: cat('Places & travel',
      `beach, island, mountain, river, bridge, castle, house, school, shop, farm, zoo, park, forest, desert, cave, volcano, lighthouse, airport, station, hospital`,
      `pyramid, Eiffel Tower, waterfall, playground, theme park, cinema, library, museum, supermarket, petrol station, campsite, harbour, igloo, jungle, motorway, roundabout, castle ruins, cruise ship, hot air balloon, ski lift`,
      `Big Ben, Stonehenge, Leaning Tower of Pisa, Great Wall of China, Statue of Liberty, Northern Lights, holiday traffic jam, lost luggage, passport control, jet lag, airport security, all inclusive, sunburnt tourist, seaside pier, Blackpool illuminations`),
    christmas: cat('Christmas',
      `snowman, present, candle, star, bell, tree, stocking, reindeer, elf, sleigh, snowflake, candy cane, angel, mince pie, cracker, holly, robin, sledge, chimney, turkey`,
      `Father Christmas, Christmas jumper, mistletoe, advent calendar, nativity play, snowball fight, gingerbread man, wrapping paper, Christmas lights, carol singers, pantomime, Christmas pudding, wreath, tinsel, North Pole, sprouts, Boxing Day, ice skating, hot chocolate, fairy lights`,
      `twelve days of Christmas, Christmas number one, Secret Santa, Christmas dinner disaster, Queen's speech, kissing under the mistletoe, Santa stuck in the chimney, Christmas Eve, Rudolph's red nose, last minute shopping, Christmas film marathon, New Year's Eve, ugly Christmas jumper, office Christmas party, Elf on the Shelf`),
    british: cat('Very British',
      `tea, queue, umbrella, rain, crown, scone, pub, bus, chips, toast, kettle, sheep, castle, beans, cricket, crumpet, pint, wellies, biscuit, flag`,
      `double decker bus, red telephone box, black cab, fish and chips, cup of tea, afternoon tea, Sunday roast, pub quiz, car boot sale, village fete, seaside, deckchair, ice cream van, morris dancers, bonfire night, Pancake Day, cheese rolling, beefeater, corgi, bulldog`,
      `stiff upper lip, apologising to a door, talking about the weather, queue jumping, Brexit, the tube, mind the gap, Big Ben, Buckingham Palace, changing of the guard, Glastonbury mud, rain on a bank holiday, seagull stealing chips, builder's tea, motorway services`),
    actions: cat('Actions',
      `run, jump, swim, dance, sleep, cry, laugh, sneeze, yawn, kick, throw, climb, sing, read, cook, wave, clap, fly, fall, hug`,
      `juggle, snore, hiccup, whistle, tiptoe, sunbathe, skip, high five, moonwalk, cartwheel, somersault, crawl, wink, shiver, sweep, knit, tickle, faint, sulk, blow bubbles`,
      `sleepwalking, brain freeze, air guitar, the robot dance, facepalm, eye roll, photobomb, selfie, thumb war, rock paper scissors, stage dive, crowd surfing, conga line, limbo, musical statues`)
  };

  // Fake Out prompts: odd things to draw, which the others then invent fake titles for.
  const PROMPTS = list(`a cat doing its taxes, a sad pizza, the world's worst superhero, a dog driving a bus, grandma's secret weapon,
    a snowman on holiday, an alien at the dentist, a shark at a birthday party, a haunted toaster, a vampire at the beach,
    the last biscuit, a cowboy riding a snail, a nervous ghost, a banana in disguise, an angry cloud, a penguin in a hot tub,
    a robot falling in love, a wizard's lost sock, the king of the pigeons, a mermaid on a bike, a tired sun, a pirate's shopping list,
    a dinosaur learning to dance, the world's tallest sandwich, a sheep in sunglasses, a scary teddy bear, a fish out of water,
    a giraffe in a tiny car, a broken time machine, a dragon's birthday cake, a frog prince on a date, a very proud potato,
    a lazy superhero, a cow on the moon, the world's smallest castle, a monster under the bed scared of the dark, a tea party for ants,
    a chicken crossing the road, a burger with legs, a confused compass, the loneliest lighthouse, a ninja granny, a cactus giving a hug,
    a spider knitting a jumper, a ghost hailing a taxi, a crab at a disco, a squirrel bank robbery, a bossy toddler, a dog's dream,
    an octopus juggling, a melting snowman's last words, a sneaky cat burglar, the moon on a diet, a hamster gym, a gorilla at a wedding,
    a rainy picnic, a balloon escaping, a sleepy volcano, an owl at a rave, a bored astronaut, a hedgehog's haircut, a worried egg,
    the tooth fairy's day off, a sandcastle invasion, a tortoise winning a race, a magic carpet traffic jam, a carrot's revenge,
    a famous worm, a duck in a business meeting, the world's worst hotel, a horse with a moustache, a jellyfish in a bowler hat,
    the queue for heaven, a sausage dog's sausage, a crocodile dentist, a party for socks, a sad clown's day off, a happy toilet`);
  const ADULT_PROMPTS = list(`a drunk penguin, the worst first date, a hangover monster, a stripper at a funeral, an awkward walk of shame,
    a naked butler, a sexy vegetable, a tipsy granny, a stag do gone wrong, a hen party on a bus, a boob on a holiday, a nudist beach volleyball,
    a booty call at 3am, the world's sexiest potato, a willy-shaped cloud, a randy goat, a snogging couple at a bus stop, beer goggles,
    a thong on a washing line, an embarrassing tattoo, a drunk text to your ex, a vampire's love bite, a lap dance for a robot,
    a bum stuck in a cat flap, a hot tub full of strangers, Cupid with a hangover, a kebab at 3am, an office party disaster,
    a wardrobe malfunction, a cougar on the prowl, fifty shades of beige, a sex toy in airport security, a horny unicorn,
    a skinny dip caught by the police, a mankini on a hairy man, a builder's bum, a drunk karaoke legend, a cheeky bum pinch,
    a fart in a lift, the morning after, a pub crawl zombie, a hickey at a job interview,
    a willy waving at a wedding, a dildo in a dishwasher, a sex swing in a garden centre, a stripper on a mobility scooter,
    a nudist at a barbecue, a gimp at a parents' evening, a golden shower in a garden, a flasher at the North Pole,
    a vibrator stuck on a train, a shagging tortoise, a horny octopus, a cock-shaped cake, a boob job gone wrong,
    a drunk vicar, a booty call to the wrong number, your nan at a strip club, Santa's sex dungeon, a camel toe in a wetsuit,
    a hairy arse in a hot tub, a wank sock on a radiator, a condom balloon animal, a porn star's day off,
    an orgy of garden gnomes, a queef in a library, the clap clinic waiting room, a dogging spot at the services,
    a shit in a hedge, a moonie at a funeral, explosive farts on a first date, a boner in a swimming pool`);

  // A short list of words not allowed when the swear filter is on (matched as whole words).
  const BLOCKED = list(`fuck, fucking, fucker, shit, shite, bitch, bastard, cunt, wanker, twat, dick, cock, prick,
    piss, pissed, arse, arsehole, asshole, bollocks, bellend, slag, slut, whore, tits, knob, nob, nonce, minge, fanny`);

  // Lower-case, strip accents and punctuation, tidy spaces.
  function normalise(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function core(s) {
    // Drop a leading article and all spaces, so "the ice-cream" == "icecream".
    return normalise(s).replace(/^(a|an|the) /, '').replace(/ /g, '');
  }
  function singular(s) {
    if (s.length > 4 && s.endsWith('ies')) return s.slice(0, -3) + 'y';
    if (s.length > 4 && /(ches|shes|xes|sses|zes)$/.test(s)) return s.slice(0, -2);
    if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
    return s;
  }
  function isMatch(guess, answer) {
    const g = core(guess), a = core(answer);
    if (!g) return false;
    return g === a || singular(g) === singular(a);
  }
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 3) return 99;
    const prev = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      let diag = prev[0];
      prev[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = prev[j];
        prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
        diag = tmp;
      }
    }
    return prev[b.length];
  }
  // Close but not right: a typo or two, or the answer hidden inside a longer guess.
  function isClose(guess, answer) {
    const g = singular(core(guess)), a = singular(core(answer));
    if (!g || g === a) return false;
    const allowed = a.length <= 3 ? 0 : a.length <= 6 ? 1 : 2;
    if (allowed && lev(g, a) <= allowed) return true;
    const words = normalise(guess).split(' ').map(singular);
    const answerWords = normalise(answer).split(' ').map(singular);
    if (answerWords.length === 1 && words.length > 1 && words.indexOf(answerWords[0]) >= 0) return true;
    return a.length >= 5 && g.length >= 4 && (a.indexOf(g) >= 0 && g.length >= a.length * 0.6);
  }
  function isRude(s) {
    const words = normalise(s).split(' ');
    return words.some((w) => BLOCKED.indexOf(w) >= 0);
  }

  global.WORDBANK = { WORDS, ADULT, CATEGORIES, PROMPTS, ADULT_PROMPTS, normalise, isMatch, isClose, isRude };
})(window);

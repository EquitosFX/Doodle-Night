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
      smooch, flirt, cheeky bum, bikini, mankini, hot tub, sauna, spank, moan, bed`),
    medium: list(`walk of shame, one night stand, booty call, morning after, lap dance, strip poker, beer goggles,
      drunk text, dirty dancing, stag do, hen party, sugar daddy, cougar, toy boy, sex toy, vibrator, love handles,
      muffin top, beer belly, camel toe, moose knuckle, builder's bum, wardrobe malfunction, brazilian wax,
      nudist beach, sex on the beach, friends with benefits, threesome, spin the bottle, truth or dare,
      seven minutes in heaven, quickie, kinky, foreplay, orgasm, fake orgasm, bum crack, wedgie, streaker,
      mile high club, pole dancer, chippendales, tinder date, dick pic, nudes, sexting, porn star, blow job,
      hand job, 69, doggy style, missionary, cowgirl, spooning, safe word, gimp suit, nipple tassels,
      edible underwear, fluffy handcuffs, sexy nurse, french kiss, hangover cure, pub crawl, jägerbomb, drinking game`),
    hard: list(`fifty shades of grey, netflix and chill, morning wood, blue balls, the birds and the bees,
      wet dream, premature ejaculation, performance anxiety, erectile dysfunction, walk-in on your parents,
      caught with your pants down, coming out of the closet, the big O, playing hard to get, friend zone,
      third wheel, rebound, ghosting, catfish, booty shaking, twerking, motorboating, teabagging, skinny dipping at midnight,
      sex dungeon, swingers party, open relationship, size matters, below the belt, getting lucky, back door,
      happy ending, wandering hands, sloppy seconds, kiss and tell, shotgun wedding, drunk dial, beer pong,
      body shots, tequila sunrise, puking in a taxi, losing your virginity, the morning after pill, pregnancy test,
      dirty talk, role play, safe sex, glory hole, golden shower, rusty trombone, dutch oven, smelly fart in a lift`)
  };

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

  global.WORDBANK = { WORDS, ADULT, normalise, isMatch, isClose, isRude };
})(window);

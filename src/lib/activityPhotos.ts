import type { PhotoSet } from './categories.ts';

/**
 * Photos for the activities on «Oppdag» (src/lib/catalog.ts). Same rules as the sets in categories.ts:
 * matched on the title, the first one is the cover, and each photo was looked at before it was added.
 */
export const ACTIVITY_PHOTOS: PhotoSet[] = [
  {
    id: 'taco',
    keywords: ['taco'],
    photos: [
      '1746635732995-ab5c6118d5a7', // friends around a table of tacos
      '1711306723534-d94adf3c2199', // tacos on a dish
      '1683062332605-4e1209d75346', // three tacos
    ],
  },
  {
    id: 'sushi',
    keywords: ['sushi'],
    photos: [
      '1562158147-f8d6fbcd76f8', // rolling sushi by hand
      '1455279032140-49a4bf46f343', // shaping a roll
      '1712725213572-443fe866a69a', // finished rolls
    ],
  },
  {
    id: 'dumplings',
    keywords: ['dumpling'],
    photos: [
      '1570604127008-f644337cfb8b', // filling dumplings together
      '1589047133531-570405874c6a', // folding one in the hand
      '1589047133481-02b4a5327d89', // dumplings in rows
    ],
  },
  {
    id: 'waffles',
    keywords: ['vaffel', 'vafler'],
    photos: [
      '1679898802722-43fc328680d3', // heart-shaped waffles
      '1565011723615-24fb1ac908f8', // waffles with cream and jam
      '1659338488967-0fff0c0480aa', // a pile of waffles
    ],
  },
  {
    id: 'soup',
    keywords: ['suppe'],
    photos: [
      '1581347860118-588a42326161', // tomato soup and bread
      '1708410262792-74d07c9f2581', // soup and slices of bread
      '1693762894461-8305cd26ba9f', // a bowl of soup
    ],
  },
  {
    id: 'fondue',
    keywords: ['fondue'],
    photos: [
      '1754910568106-e71804067c2c', // bread in the cheese pot
      '1512594282804-b5f400408c9d', // fondue shared at the table
      '1754910568188-6f303fd38d81', // fondue outdoors in winter
    ],
  },
  {
    id: 'baking',
    keywords: ['bakekonkurranse', 'bakekveld', 'bakedag'],
    photos: [
      '1605433247501-698725862cea', // baking together at the counter
      '1570692408135-37cfdf2a83d5', // putting a cake together
      '1598099868105-f962cc79a87e', // slices of cake on the table
    ],
  },
  {
    id: 'worldDinner',
    keywords: ['verdensmiddag'],
    photos: [
      '1683553613848-7bf405f7082e', // friends serving food in the kitchen
      '1556909172-bd5315ff61a0', // cooking side by side
      '1683549387218-f52690727f51', // filling the plates
    ],
  },
  {
    id: 'progressiveDinner',
    keywords: ['vandremiddag'],
    photos: [
      '1778694277039-5cbf0b9a1fcf', // dinner by candlelight
      '1778949367481-04f79bfc76fb', // candles and friends at the table
    ],
  },
  {
    id: 'dinnerClub',
    keywords: ['middagsklubb'],
    photos: [
      '1761092315416-ed229b18e3d6', // long table with flowers
      '1783818412534-370b60b8a1d8', // a set table
      '1795523844537-04b47bec19b7', // food and candles
    ],
  },
  {
    id: 'creamBuns',
    keywords: ['fastelavn'],
    photos: [
      '1582486983320-12feb082b528', // two cream buns
      '1708199068484-76e6a9769225', // cream bun with almonds
      '1581372541770-011281357adf', // a tray of cream buns
    ],
  },
  {
    id: 'gameTournament',
    keywords: ['spillturnering'],
    photos: [
      '1677188010559-0667a1ed33a0', // board game at the table
      '1609950436102-9eaf3cb5e17a', // pulling a block from the tower
      '1514863775978-c611132e6691', // table football
    ],
  },
  {
    id: 'musicQuiz',
    keywords: ['musikkquiz'],
    photos: [
      '1582730147924-d92f4da00252', // records in many colours
      '1576525865260-9f0e7cfb02b3', // holding up a record
      '1488841714725-bb4c32d1ac94', // looking through records
    ],
  },
  {
    id: 'karaoke',
    keywords: ['karaoke'],
    photos: [
      '1758526213831-8f55f4e475f3', // two friends singing into hairbrushes
      '1758525865228-7ead2d650b60', // singing with a guitar
      '1758525865148-8264a9f0eedc', // dancing and singing on the bed
    ],
  },
  {
    id: 'presentation',
    keywords: ['presentasjonskveld'],
    photos: [
      '1764006195843-e6f9a5781500', // friends gathered in a living room
      '1582298538104-fe2e74c27f59', // high five over the laptops
    ],
  },
  {
    id: 'drawAndGuess',
    keywords: ['tegn og gjett'],
    photos: [
      '1752650736242-d06f95024793', // drawing together
      '1508774101194-35d66eccbf63', // pencil on paper
    ],
  },
  {
    id: 'chess',
    keywords: ['sjakk'],
    photos: [
      '1590062735872-79dafb43a7ea', // two friends playing chess
      '1734467358727-1061f433212d', // hand over the board
      '1515600467781-911b35a7e539', // chess outdoors
    ],
  },
  {
    id: 'rolePlaying',
    keywords: ['rollespill'],
    photos: [
      '1549056572-75914d5d5fd4', // figures on the game table
      '1696197819150-9645c9256577', // a twenty-sided die
      '1664027337355-b2bb1c4dc463', // cards and dice in hand
    ],
  },
  {
    id: 'fiveGames',
    keywords: ['femkamp'],
    photos: [
      '1772517403501-c4bb361a4bdc', // tug of war outdoors
      '1692366850335-9415ee4724c8', // pulling together
      '1781552037074-0401ab250c53', // two teams and a rope
    ],
  },
  {
    id: 'cityHunt',
    keywords: ['rebus'],
    photos: [
      '1752650143275-fb7ef0c27dfc', // friends with a map in town
      '1752650143291-a049c42b15f2', // finding the way
      '1752650143336-75cf018b48f4', // reading the map
    ],
  },
  {
    id: 'minigolf',
    keywords: ['minigolf'],
    photos: [
      '1661768227053-504d6857f5c9', // putting on a minigolf course
      '1564607890610-2172bf275043', // club and red ball
      '1657085716783-c0afbdabf96e', // a course among trees
    ],
  },
  {
    id: 'shuffleboard',
    keywords: ['shuffleboard'],
    photos: [
      '1530119412657-4f6cd87aad79', // pucks on the board
    ],
  },
  {
    id: 'darts',
    keywords: ['dart'],
    photos: [
      '1628440501245-393606514a9e', // darts in the board
      '1629721671030-a83edbb11211', // three darts close to the middle
      '1704823822189-7a4cc1bc3fab', // dartboard on a wooden wall
    ],
  },
  {
    id: 'billiards',
    keywords: ['biljard'],
    photos: [
      '1780148564823-4b35a139f5b0', // friends around a pool table
      '1777558123769-02830c0e9779', // playing pool
      '1783615693299-eb9fa562a1bb', // lining up the shot
    ],
  },
  {
    id: 'curling',
    keywords: ['curling'],
    photos: [
      '1576720488416-cb0dc4735870', // a curling hall
    ],
  },
  {
    id: 'kubb',
    keywords: ['kubb'],
    photos: [
      '1688413235039-c6a2f715787e', // throwing sticks on the lawn
      '1781863065569-26b9378584fe', // friends in the park
    ],
  },
  {
    id: 'boccia',
    keywords: ['boccia', 'petanque'],
    photos: [
      '1565971604539-abd572d9b680', // balls on the grass
      '1699796266946-84ee5ef9f52d', // balls on gravel
      '1788045367062-5dd62399ce41', // close to the small one
    ],
  },
  {
    id: 'knitting',
    keywords: ['strikk'],
    photos: [
      '1632649027900-389e810204e6', // hands knitting
      '1762034654206-e7a385a435f0', // knitting in the lap
      '1582848107228-fa0241df8016', // yarn and needles
    ],
  },
  {
    id: 'painting',
    keywords: ['malekveld'],
    photos: [
      '1752649935124-f5a7ac531a97', // two friends painting
      '1752649936574-84227cafab50', // painting at the easel
      '1752649935791-46de93c304f5', // helping with the canvas
    ],
  },
  {
    id: 'clothesSwap',
    keywords: ['klesbytte'],
    photos: [
      '1582719188393-bb71ca45dbb9', // jumpers on a rack
      '1540221652346-e5dd6b50f3e7', // a full clothes rack
      '1532453288672-3a27e9be9efd', // colourful clothes
    ],
  },
  {
    id: 'plantSwap',
    keywords: ['plantebytte'],
    photos: [
      '1675894839721-fc3a5826cd82', // potting plants together
      '1766902674264-d5b904d43892', // cuttings in glass
      '1765261221562-8635078ad0ec', // small plants in pots
    ],
  },
  {
    id: 'shortFilm',
    keywords: ['kortfilm'],
    photos: [
      '1631552647503-c15f616f8cd2', // filming friends at a table
      '1673557477421-e39267c6ea0d', // laughing behind the camera
      '1543242788-08dfa77618c4', // setting up a scene
    ],
  },
  {
    id: 'jam',
    keywords: ['jamkveld'],
    photos: [
      '1619538036719-af01c2eb1f41', // friends with a guitar by the sea
      '1661925501942-b0c9a9eab08e', // two guitars
      '1758525863561-b33f7d5d97ff', // learning the chords
    ],
  },
  {
    id: 'wreath',
    keywords: ['kransekveld', 'julekrans', 'adventskrans', 'kransebinding'],
    photos: [
      '1544928147-79a2dbc1f389', // friends making wreaths at a long table
      '1544928147-cc3d2d412d46', // binding a wreath
      '1642029033444-9bf8327d85fa', // hands and pine branches
    ],
  },
  {
    id: 'pumpkins',
    keywords: ['gresskar'],
    photos: [
      '1703237390683-64e277f44fbd', // four carved pumpkins
      '1508361001413-7a9dca21d08a', // two lit pumpkins
      '1762568639426-eca531913826', // pumpkins on the steps
    ],
  },
  {
    id: 'moving',
    keywords: ['flytte'],
    photos: [
      '1758523671087-b256bbbca475', // carrying boxes in
      '1758523671139-33fd9913e456', // laughing with the boxes
      '1663625318264-695d2d04f11a', // boxes by the window
    ],
  },
  {
    id: 'workDay',
    keywords: ['dugnad'],
    photos: [
      '1581578017306-7334b15283df', // working in the garden together
      '1524247108137-732e0f642303', // planting flowers
      '1607491281151-76c7c48e8c49', // a freshly painted fence
    ],
  },
  {
    id: 'bouldering',
    keywords: ['buldr', 'klatring'],
    photos: [
      '1689775884478-9ed19b79d659', // climbing a colourful wall
      '1730659071194-4c833ac5da4e', // friends in the bouldering hall
      '1564769662533-4f00a87b4056', // reaching for the next hold
    ],
  },
  {
    id: 'discGolf',
    keywords: ['frisbee', 'diskgolf'],
    photos: [
      '1725724636270-01f1b53ac17a', // throwing at the basket at sunset
      '1655161917614-5088a9a7a26d', // disc golf in the park
      '1665625467193-7fa2f77b4641', // a basket on the course
    ],
  },
  {
    id: 'badminton',
    keywords: ['badminton'],
    photos: [
      '1718452739586-5b467f1f109b', // reaching for the shuttlecock
      '1764173040188-8194f7738e49', // playing doubles
      '1717142064770-e996bbeb4918', // racket ready
    ],
  },
  {
    id: 'tableTennis',
    keywords: ['bordtennis'],
    photos: [
      '1461748659110-16121c049d52', // two friends playing table tennis
      '1593442808948-b1df0a8f8047', // waiting for the serve
      '1611251135345-18c56206b863', // two bats and a ball
    ],
  },
  {
    id: 'pickleball',
    keywords: ['pickleball'],
    photos: [
      '1665855031742-a87f5964adf1', // four on a pickleball court
      '1723004714201-cf224222b897', // hitting the ball
      '1618551763300-dc7eb8ce3560', // low volley
    ],
  },
  {
    id: 'basketball',
    keywords: ['basket'],
    photos: [
      '1792160452155-e6799fd341ef', // friends playing basketball
      '1705594858888-90d164689257', // close match outdoors
      '1562552052-4e9f2d8e8a4e', // a game in the evening sun
    ],
  },
  {
    id: 'volleyball',
    keywords: ['volley'],
    photos: [
      '1562552052-c72ceddf93dc', // volleyball in the sand
      '1592656094267-764a45160876', // ball under the net
      '1519046947096-f43d6481532b', // volleyball on the beach
    ],
  },
  {
    id: 'cycling',
    keywords: ['sykkel', 'sykle'],
    photos: [
      '1717180436987-089b88a2d782', // cycling a country road
      '1735216228027-fe31c23474ce', // cycling into the sunset
      '1541625810516-44f1ce894bcd', // two friends on bikes
    ],
  },
  {
    id: 'rollerSkating',
    keywords: ['rulleskøyte'],
    photos: [
      '1665213278563-7e6a91ae6807', // skates on
      '1663760900588-a0fdcfa71469', // carrying the skates
    ],
  },
  {
    id: 'dancing',
    keywords: ['dansekurs', 'dansekveld', 'swingkurs', 'salsa'],
    photos: [
      '1524594152303-9fd13543fe6e', // dancing in a studio
      '1619107372089-9b05ed524774', // dancers in the light
    ],
  },
  {
    id: 'trampoline',
    keywords: ['trampoline'],
    photos: [
      '1751235641041-d5037f5ceb87', // trampoline park
      '1751235640841-d8d1035a80f0', // a wall to jump at
    ],
  },
  {
    id: 'swimmingPool',
    keywords: ['svømmehall', 'basseng'],
    photos: [
      '1558658862-77693bcc4e97', // an indoor pool
      '1730244548329-4ae2f4fcaa7c', // lanes in the pool
      '1558617320-e695f0d420de', // clear water
    ],
  },
  {
    id: 'treePark',
    keywords: ['klatrepark'],
    photos: [
      '1768350329817-18f40af5faac', // on the way up between the trees
      '1768350329800-3a3231d18ab3', // platforms in the forest
    ],
  },
  {
    id: 'workout',
    keywords: ['trening sammen'],
    photos: [
      '1770270402445-b72169c6e48a', // high five after training
      '1607962837359-5e7e89f86776', // warming up outdoors
      '1770269845802-99a69d9a29a9', // done for today
    ],
  },
  {
    id: 'campfire',
    keywords: ['bålkveld', 'bålkos'],
    photos: [
      '1758272960336-e304478e50de', // friends with a guitar by the fire
      '1758272960374-343f5eb7fdcd', // around the fire by the water
      '1606782584648-8757f803e2cb', // coffee kettle over the fire
    ],
  },
  {
    id: 'tent',
    keywords: ['telt'],
    photos: [
      '1526491109672-74740652b963', // tent by the sea at sunrise
      '1689835776101-2ea941fcb315', // red tent with a view
      '1523280988476-b7490bb036e1', // camp by the fjord
    ],
  },
  {
    id: 'hammock',
    keywords: ['hengekøye'],
    photos: [
      '1445307806294-bff7f67ff225', // hammock over a lake
      '1527594488302-1c63bc6490b6', // hammock in the mountains
      '1526471873993-f236a150a764', // reading in a hammock
    ],
  },
  {
    id: 'northernLights',
    keywords: ['nordlys'],
    photos: [
      '1525340581945-d5e2b09641c4', // someone under the northern lights
      '1639512464796-315a29c939c9', // northern lights over the trees
      '1739233841148-930a9bb2eb90', // northern lights over a village
    ],
  },
  {
    id: 'stars',
    keywords: ['stjernekik', 'stjernehimmel'],
    photos: [
      '1610288733460-14f838fc590b', // friends under the Milky Way
      '1452611545118-2b35b308caf5', // a sky full of stars
      '1607541247367-b1280a92e6f2', // stars over a tree
    ],
  },
  {
    id: 'crabs',
    keywords: ['krabbefiske', 'krabbetur'],
    photos: [
      '1606410847664-a0fbbaec4422', // a crab in the hand
      '1629129548803-b18c50794cc2', // a crab held up by the sea
      '1787313879265-3121f1568273', // a small crab
    ],
  },
  {
    id: 'berries',
    keywords: ['bærtur', 'bærplukk'],
    photos: [
      '1658507243054-48bcbef1e78c', // cups full of blueberries
      '1764712999467-2a7a22d80f96', // berries in the hand
      '1789066462541-060e02a68f4c', // ripe berries in the heather
    ],
  },
  {
    id: 'paddling',
    keywords: ['padletur', 'kajakk', 'kano'],
    photos: [
      '1774847558989-5b44fb78026a', // canoes on a quiet lake
      '1569965335962-2317ff2a7658', // kayak bow and a friend ahead
      '1778278553576-5ba88bfd3bbd', // paddling below the mountains
    ],
  },
  {
    id: 'morningSwim',
    keywords: ['morgenbad'],
    photos: [
      '1762182229647-6b653961bf22', // swimming at sunrise
      '1743594343050-f2d1060d0571', // heads above calm water
      '1790360594485-99b1b45c041b', // on the shore in the morning
    ],
  },
  {
    id: 'snowshoes',
    keywords: ['truge'],
    photos: [
      '1576866946478-8d0d015bf3e5', // friends on snowshoes in the forest
      '1641811145041-da63e6775b2c', // crossing a white hill
      '1551495202-12603620fede', // a group in the snow
    ],
  },
  {
    id: 'snowballs',
    keywords: ['snøball'],
    photos: [
      '1765958945939-c610e2b6cdc4', // friends playing in the snow
      '1775673684097-523c66a3204f', // two against each other
      '1582548962758-37fbb26b973c', // throwing a snowball
    ],
  },
  {
    id: 'nightWalk',
    keywords: ['kveldstur'],
    photos: [
      '1510903678596-8a615b68eb16', // a torch in the dark forest
      '1704690879917-c882776c0c1f', // friends with headlamps
      '1704690879247-62a4062402cd', // headlamps on
    ],
  },
  {
    id: 'beachCleanup',
    keywords: ['strandrydd'],
    photos: [
      '1610093703375-6d8fd641294b', // cleaning a beach together
      '1610093674388-cee0337f2684', // filling the bags
      '1758599668949-5118d71838fd', // picking litter by the water
    ],
  },
  {
    id: 'treasureHunt',
    keywords: ['skattejakt'],
    photos: [
      '1758272959216-001cf6ef494f', // friends with a map in the forest
      '1758272959140-e727ef77bbda', // looking around for clues
      '1758272959218-7d88c8c4cec5', // searching between the rocks
    ],
  },
  {
    id: 'walk',
    keywords: ['gåtur'],
    photos: [
      '1536010305525-f7aa0834e2c7', // three friends walking and laughing
      '1549057446-9f5c6ac91a04', // friends side by side in town
      '1758525223193-1bd8fca96ef3', // coffee on the way
    ],
  },
  {
    id: 'museum',
    keywords: ['museum'],
    photos: [
      '1758592376385-d5296e694beb', // looking at paintings
      '1569783721854-33a99b4c0bae', // friends in front of a picture
      '1653987255814-3b4c05832660', // an old gallery
    ],
  },
  {
    id: 'fleaMarket',
    keywords: ['loppemarked'],
    photos: [
      '1516382461343-35e1ba016e01', // books and clothes on the tables
      '1685883518161-63ccb05aef83', // clothes at a market
      '1623503664086-475867ec20b3', // old things in a pile
    ],
  },
  {
    id: 'photoWalk',
    keywords: ['fototur'],
    photos: [
      '1794301717531-c7fd72240864', // three friends with cameras
      '1752650143548-220e3c3dd6f0', // posing for a picture
      '1752650144176-706bb77c47ff', // a selfie in town
    ],
  },
  {
    id: 'standup',
    keywords: ['standup', 'stand-up'],
    photos: [
      '1585347110520-7a8a5c77af09', // microphone in front of orange
      '1475721027785-f74eccf877e2', // microphone and audience
      '1511671782779-c97d3d27a1d4', // microphone in the light
    ],
  },
  {
    id: 'bunHunt',
    keywords: ['bollejakt'],
    photos: [
      '1530006261244-0ae043004358', // fresh cinnamon buns
      '1578633701951-3a2a5318e2f0', // coffee and a bun
      '1593872423141-bb230bd352c6', // buns before baking
    ],
  },
  {
    id: 'christmasMarket',
    keywords: ['julemarked'],
    photos: [
      '1544176617-98a2c9f5ba9e', // friends at a christmas market
      '1576562331281-d09e46af9854', // stalls in a row
      '1765044203136-fa42c59771ff', // lights over the stalls
    ],
  },
  {
    id: 'stadium',
    keywords: ['stadion'],
    photos: [
      '1665413811904-bc5bc4c7f013', // watching the match from the stands
      '1735587804695-11f2e2615ffd', // supporters in red
      '1780766382525-df0b33e92c27', // evening match
    ],
  },
  {
    id: 'festival',
    keywords: ['festival', 'festivalbord', 'sommerbris'],
    photos: [
      '1770732165497-ccd5066f0bdf', // on the way into the festival
      '1561577862-49a301dda61b', // dancing in the evening sun
      '1772204847194-b656c66c07b8', // between the tents
    ],
  },
  {
    id: 'morningCoffee',
    keywords: ['morgenkaffe'],
    photos: [
      '1653762379343-05d65154e11f', // two friends and coffee by the window
      '1710880694444-970aaf7e7f97', // coffee around the table
    ],
  },
  {
    id: 'reading',
    keywords: ['lesekveld'],
    photos: [
      '1739292774732-09443c4c9478', // two friends reading on the sofa
      '1499257398700-43669759a540', // a book in a blanket
      '1603831905217-8c2f485a2e20', // reading by the light
    ],
  },
  {
    id: 'bookClub',
    keywords: ['bokklubb'],
    photos: [
      '1763896081109-ed6bf56ae955', // three with their books open
      '1460518451285-97b6aa326961', // reading outside together
      '1630343710506-89f8b9f21d31', // a book on a blanket
    ],
  },
  {
    id: 'studying',
    keywords: ['studiekveld'],
    photos: [
      '1522202176988-66273c2fd55f', // laughing over the laptops
      '1543269865-cbf427effbad', // working together
      '1523240795612-9a054b0db644', // heads together over the books
    ],
  },
  {
    id: 'homeSpa',
    keywords: ['hjemmespa'],
    photos: [
      '1787724778907-fc8f1f9cc0f0', // pillow fight in bathrobes
      '1787724777728-220ea9321653', // dancing in bathrobes
    ],
  },
  {
    id: 'photoAlbum',
    keywords: ['bildekveld'],
    photos: [
      '1528569937393-ee892b976859', // an old photo album
      '1595981235363-6cf7a4a34c76', // polaroids on the table
      '1796096390788-3e8a89e8a3ec', // pointing at an old picture
    ],
  },
  {
    id: 'series',
    keywords: ['seriekveld'],
    photos: [
      '1772724317636-f1e42ce7b5cd', // friends on the sofa with snacks
      '1714978444538-9097293e5b20', // watching together
      '1714978444217-64eab30b5e78', // the whole gang by the tv
    ],
  },
  {
    id: 'grandPrix',
    keywords: ['grand prix'],
    photos: [
      '1714978444365-ad6954ea925d', // cheering at the tv
      '1772724317465-1b229eab9c07', // sofa and snacks
    ],
  },
  {
    id: 'easterEggs',
    keywords: ['påskeegg'],
    photos: [
      '1773491355068-4ca459e029b7', // a basket of painted eggs
      '1586738730873-bdd59a596a2d', // finding eggs in the grass
      '1457301353672-324d6d14f471', // eggs in a nest
    ],
  },
  {
    id: 'advent',
    keywords: ['advent'],
    photos: [
      '1763290808558-921cf9257bf2', // advent candles and lights
      '1577025728734-7ec67bdb97d0', // four red candles
      '1476900164809-ff19b8ae5968', // small flames in the dark
    ],
  },
  {
    id: 'betweenDays',
    keywords: ['romjul'],
    photos: [
      '1544944047-2a34011ef4ae', // two friends by the christmas tree
      '1546512347-3ad629c193c5', // talking behind the tree
      '1766422646104-49661299db4b', // a tree by the window
    ],
  },
  {
    id: 'housewarming',
    keywords: ['innflytting'],
    photos: [
      '1714978444682-ec94488848e9', // friends and pizza on the floor
      '1519671282429-b44660ead0a7', // pizza at the counter
    ],
  },
  {
    id: 'surprise',
    keywords: ['overraskelsesfest'],
    photos: [
      '1758275557598-00d4d4b78ef0', // a cake in the park
      '1758275557720-37123c8eea5c', // hands over the eyes
      '1758275557764-0fc337d4b747', // the candles are lit
    ],
  },
  {
    id: 'reunion',
    keywords: ['gjenforening'],
    photos: [
      '1758613171187-9a41d0fc93ab', // four friends arm in arm
      '1758275557473-6e6359ced762', // laughing in the park
      '1768244016470-271b210a8407', // hugging
    ],
  },
  {
    id: 'trip',
    keywords: ['ferie', 'charter', 'syden', 'utenlandstur'],
    photos: [
      '1511632765486-a01980e01a18', // friends at sunset, arms around each other
      '1529156069898-49953e39b3ac', // friends sitting on a wall with a view
      '1548957175-84f0f9af659e', // overlooking mountains
    ],
  },
  {
    id: 'cityBreak',
    keywords: ['byferie'],
    photos: [
      '1616036902568-fa623d8f0c0a', // an old street full of people
      '1546610072-90a8cdd6aa4d', // houses along the canal
      '1667053312990-c17655704190', // cafés by the water
    ],
  },
  {
    id: 'roadTrip',
    keywords: ['roadtrip'],
    photos: [
      '1756142008330-87dc106322a4', // friends leaning out of the car
      '1564415051543-cb73a7468103', // on the roof at dusk
      '1571352153719-2810f055b861', // the road ahead
    ],
  },
  {
    id: 'train',
    keywords: ['togtur'],
    photos: [
      '1688248018567-a9a857387e86', // the landscape rushing by
      '1527249014055-1b2b9d5e9fbe', // looking out together
      '1571893652827-a3e071ab463b', // an old blue train
    ],
  },
  {
    id: 'poker',
    keywords: ['poker'],
    photos: [
      '1626775238053-4315516eedc9', // cards and stacks of chips
      '1596451190630-186aff535bf2', // looking at the cards
      '1542145272-597f274b38ab', // chips in piles
    ],
  },
  {
    id: 'potluck',
    keywords: ['knytteknute', 'spleisemiddag', 'koldtbord'],
    photos: [
      '1776267073571-613ae5c70511', // homemade food on the counter
      '1751651054926-36ea440bb06c', // dishes in a row
      '1793233066433-4c4581727327', // cake and small dishes
    ],
  },
  {
    id: 'viaFerrata',
    keywords: ['via ferrata'],
    photos: [
      '1545212586-f25d3631b77f', // climbers on a steel cable up a wall
      '1543688531-7b682a374768', // on the iron steps
      '1543688531-441b5e0d2004', // clipped to the cable
      '1697564677699-807b4c63fdd0', // high up on the rock
    ],
  },
  {
    id: 'dayHut',
    keywords: ['dagsturhytte'],
    photos: [
      '1698601275932-6f9bd7150097', // a small cabin with a turf roof on the heath
    ],
  },
  {
    id: 'waffleWalk',
    keywords: ['vaffeltur'],
    photos: [
      '1752230446597-a5b08f8647e4', // a path through the forest
    ],
  },
  {
    id: 'hike',
    keywords: ['fjelltur', 'topptur'],
    photos: [
      '1628531832865-989e137150ce', // friends on a mountain path
      '1713355271937-2a5861ea9efd', // friends on the ledge above the fjord
      '1713355271931-0c008f2f1b16', // the view from the top
    ],
  },
  {
    id: 'cinema',
    keywords: ['kinotur'],
    photos: [
      '1608170825938-a8ea0305d46c', // popcorn in the cinema
      '1729006427708-691ff0d43963', // red seats and a screen
      '1585647347384-2593bc35786b', // buckets of popcorn
    ],
  },
  {
    id: 'cards',
    keywords: ['kortkveld', 'kortspill'],
    photos: [
      '1764786076961-cf295d0600bc', // friends playing cards
      '1601162937667-08f083516d57', // dealing
      '1503482618211-c70b46ede8b0', // a hand of cards
    ],
  },
  {
    id: 'summer_party',
    keywords: ['sommerfest'],
    photos: [
      '1782500161728-3920566cd907', // friends eating outdoors
      '1773797175918-280600f94452', // string lights in the garden
      '1681657687044-9bde75edb38e', // a late summer dinner
    ],
  },
  {
    id: 'skiWeekend',
    keywords: ['skihelg'],
    photos: [
      '1759281944533-a9eea164ffe3', // a log cabin in the snow
      '1789655574010-fc887edd7448', // the lodge by the slope
      '1577910277144-10be41309dec', // outside the cabin
    ],
  },
];

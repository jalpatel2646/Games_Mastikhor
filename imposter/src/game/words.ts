import type { WordPackId } from './types.ts';

export interface WordEntry {
  word: string;
  /** Related decoy word given to Imposter in Undercover mode */
  decoy: string;
  /** Rich pool of distinct 1-word clues so even 10-player games never repeat */
  clues: readonly string[];
}

export interface WordPack {
  id: Exclude<WordPackId, 'all'>;
  label: string;
  hint: string;
  /** Broad category-safe fallback clues if a 10-player game runs past an entry's clues */
  generalClues: readonly string[];
  entries: readonly WordEntry[];
}

export const UNIVERSAL_FALLBACK_CLUES: readonly string[] = [
  'Classic', 'Familiar', 'Iconic', 'Distinct', 'Common', 'Popular', 'Simple', 'Subtle',
  'Memory', 'Everyday', 'Essential', 'Notable', 'Original', 'Timeless', 'Signature', 'Noticeable',
  'Recognized', 'Frequent', 'Standard', 'Typical', 'Genuine', 'Shared', 'Special', 'Handy',
  'Practical', 'Useful', 'Charming', 'Beloved', 'Modern', 'Vintage', 'Local', 'Global',
  'Texture', 'Detail', 'Shape', 'Mood', 'Moment', 'Habit', 'Routine', 'Favorite',
];

export const WORD_PACKS: readonly WordPack[] = [
  {
    id: 'india',
    label: 'India Special',
    hint: 'Indian Culture & Icons',
    generalClues: [
      'Heritage', 'Vibrant', 'Desi', 'Tradition', 'Festive', 'Bustling', 'Aromatic', 'Warmth',
      'Culture', 'Gathering', 'Street', 'Courtyard', 'Evening', 'Colorful', 'Regional', 'Joyful',
      'Hospitality', 'Market', 'Celebration', 'Flavorful', 'Lively', 'Nostalgia', 'Crowd', 'Season',
    ],
    entries: [
      { word: 'Biryani', decoy: 'Pulao', clues: ['Saffron', 'Pot', 'Spicy', 'Feast', 'Layered', 'Basmati', 'Aroma', 'Raita', 'Slowcook', 'Cardamom', 'Steam', 'Dum', 'Royal', 'Dinner'] },
      { word: 'Chai', decoy: 'Coffee', clues: ['Ginger', 'Steaming', 'Cup', 'Evening', 'Kettle', 'Clove', 'Kadak', 'Biscuit', 'Milky', 'Stall', 'Monsoon', 'Simmer', 'Saucer', 'Sip'] },
      { word: 'Auto Rickshaw', decoy: 'Taxi', clues: ['Three', 'Meter', 'Yellow', 'Traffic', 'Green', 'Handlebar', 'Horn', 'Canopy', 'Ride', 'Shortcut', 'Corner', 'Commute', 'Engine', 'Fare'] },
      { word: 'Taj Mahal', decoy: 'Red Fort', clues: ['Marble', 'Agra', 'River', 'Monument', 'Dome', 'Garden', 'Sunrise', 'Arch', 'Symmetry', 'Wonder', 'Yamuna', 'White', 'Reflection', 'Minaret'] },
      { word: 'Samosa', decoy: 'Kachori', clues: ['Triangle', 'Crispy', 'Chutney', 'Snack', 'Filling', 'Peas', 'Fried', 'Flaky', 'Potato', 'Golden', 'Pyramid', 'Tangy', 'Plate', 'Stuffed'] },
      { word: 'Diwali', decoy: 'Holi', clues: ['Lamps', 'Sweet', 'Lantern', 'Night', 'Sparkle', 'Clay', 'Glow', 'Decor', 'Sweets', 'Gold', 'Autumn', 'Wishes', 'Rangoli', 'Bright'] },
      { word: 'Monsoon', decoy: 'Winter', clues: ['Umbrella', 'Cloud', 'Puddle', 'Smell', 'Thunder', 'Raindrop', 'Lush', 'Humidity', 'Pakora', 'Splash', 'Drizzle', 'Breeze', 'Drenched', 'July'] },
      { word: 'Cricket', decoy: 'Kabaddi', clues: ['Pitch', 'Boundary', 'Over', 'Stadium', 'Wicket', 'Spin', 'Jersey', 'Bat', 'Umpire', 'Catch', 'Six', 'Century', 'Innings', 'Crease'] },
      { word: 'Dosa', decoy: 'Idli', clues: ['Golden', 'Fermented', 'Crispy', 'Flat', 'Sambar', 'Tawa', 'Batter', 'Rolled', 'Coconut', 'Breakfast', 'Thin', 'Savory', 'South', 'Griddle'] },
      { word: 'Bollywood', decoy: 'Hollywood', clues: ['Dance', 'Drama', 'Song', 'Poster', 'Hero', 'Chorus', 'Cinema', 'Premiere', 'Mumbai', 'Glamour', 'Sequel', 'Choreo', 'Dialogue', 'Romance'] },
      { word: 'Pani Puri', decoy: 'Chaat', clues: ['Hollow', 'Tangy', 'Mint', 'Street', 'Crunch', 'Tamarind', 'Puff', 'Vendor', 'Spiced', 'Bite', 'Bowl', 'Chilled', 'Crisp', 'Stuff'] },
      { word: 'Rangoli', decoy: 'Mehendi', clues: ['Doorstep', 'Powder', 'Symmetry', 'Festival', 'Petal', 'Floor', 'Chalk', 'Pattern', 'Lotus', 'Threshold', 'Bright', 'Art', 'Circle', 'Welcome'] },
    ],
  },
  {
    id: 'food',
    label: 'Food & Drinks',
    hint: 'Food & Kitchen',
    generalClues: [
      'Kitchen', 'Plate', 'Recipe', 'Tasting', 'Serving', 'Fresh', 'Table', 'Flavor',
      'Bite', 'Craving', 'Napkin', 'Fork', 'Platter', 'Warm', 'Aroma', 'Chef',
      'Course', 'Menu', 'Treat', 'Shared', 'Pantry', 'Feast', 'Crumb', 'Savory',
    ],
    entries: [
      { word: 'Pizza', decoy: 'Lasagna', clues: ['Slice', 'Oven', 'Melted', 'Box', 'Crust', 'Cheese', 'Oregano', 'Round', 'Delivery', 'Topping', 'Triangle', 'Dough', 'Sauce', 'Woodfire'] },
      { word: 'Sushi', decoy: 'Ramen', clues: ['Roll', 'Rice', 'Wasabi', 'Chopsticks', 'Seaweed', 'Soy', 'Bamboo', 'Fresh', 'Bite', 'Ginger', 'Maki', 'Platter', 'Vinegar', 'Raw'] },
      { word: 'Ice Cream', decoy: 'Yogurt', clues: ['Cone', 'Melt', 'Scoop', 'Summer', 'Freezer', 'Sundae', 'Vanilla', 'Sprinkle', 'Cold', 'Creamy', 'Parlor', 'Waffle', 'Swirl', 'Lick'] },
      { word: 'Burger', decoy: 'Sandwich', clues: ['Patty', 'Bun', 'Grill', 'Stack', 'Pickles', 'Sesame', 'Lettuce', 'Diner', 'Fries', 'Melt', 'Mustard', 'Wrapper', 'Juicy', 'Layers'] },
      { word: 'Pancake', decoy: 'Waffle', clues: ['Syrup', 'Stack', 'Morning', 'Fluffy', 'Batter', 'Flip', 'Maple', 'Skillet', 'Butter', 'Round', 'Brunch', 'Griddle', 'Drizzle', 'Golden'] },
      { word: 'Chocolate', decoy: 'Caramel', clues: ['Cocoa', 'Square', 'Sweet', 'Foil', 'Velvet', 'Dark', 'Melt', 'Bar', 'Dessert', 'Truffle', 'Rich', 'Box', 'Roast', 'Ganache'] },
      { word: 'Popcorn', decoy: 'Chips', clues: ['Kernel', 'Butter', 'Cinema', 'Bucket', 'Fluffy', 'Pop', 'Salt', 'Snack', 'Couch', 'Warm', 'Crunchy', 'White', 'Caramel', 'Bag'] },
      { word: 'Mango', decoy: 'Papaya', clues: ['Pit', 'Juice', 'Golden', 'Orchard', 'Tropical', 'Ripe', 'Sweet', 'Summer', 'Smoothie', 'Slice', 'Fragrant', 'Yellow', 'Pulp', 'Peel'] },
      { word: 'Pasta', decoy: 'Noodles', clues: ['Boil', 'Sauce', 'Twirl', 'Parmesan', 'Garlic', 'Basil', 'Strainer', 'AlDente', 'Bowl', 'Olive', 'Fork', 'Herbs', 'Steam', 'Italian'] },
      { word: 'Coffee', decoy: 'Tea', clues: ['Bean', 'Roast', 'Morning', 'Mug', 'Espresso', 'Foam', 'Bitter', 'Aroma', 'Brew', 'Filter', 'Cafe', 'Grind', 'Latte', 'Perk'] },
      { word: 'Taco', decoy: 'Burrito', clues: ['Shell', 'Fold', 'Salsa', 'Crunch', 'Lime', 'Filling', 'Cilantro', 'Spice', 'Tuesday', 'Corn', 'Hold', 'Zesty', 'Cheese', 'Avocado'] },
      { word: 'Donut', decoy: 'Cupcake', clues: ['Glaze', 'Hole', 'Bakery', 'Frosting', 'Sprinkles', 'Ring', 'Dozen', 'Box', 'Sugar', 'Soft', 'Fried', 'Sweet', 'Round', 'Icing'] },
    ],
  },
  {
    id: 'places',
    label: 'Places',
    hint: 'Locations & Travel',
    generalClues: [
      'Entrance', 'Signage', 'Map', 'Hallway', 'Visitors', 'Building', 'Ceiling', 'Floors',
      'Corner', 'Pathway', 'Destination', 'District', 'View', 'Atmosphere', 'Hours', 'Bench',
      'Steps', 'Lighting', 'Busy', 'Quiet', 'Address', 'Journey', 'Landmark', 'Space',
    ],
    entries: [
      { word: 'Airport', decoy: 'Train Station', clues: ['Runway', 'Gate', 'Luggage', 'Passport', 'Boarding', 'Terminal', 'Tower', 'Security', 'Flight', 'Belt', 'Lounge', 'Dutyfree', 'Ticket', 'Landing'] },
      { word: 'Hospital', decoy: 'Clinic', clues: ['Siren', 'Ward', 'Chart', 'Monitor', 'Nurse', 'Corridor', 'Sterile', 'Scrubs', 'Emergency', 'Bed', 'Quiet', 'Checkup', 'Pulse', 'Desk'] },
      { word: 'Library', decoy: 'Bookstore', clues: ['Whisper', 'Shelf', 'Borrow', 'Card', 'Index', 'Quiet', 'Lamp', 'Return', 'Stacks', 'Reading', 'Oak', 'Spine', 'Desk', 'Aisle'] },
      { word: 'Beach', decoy: 'Lake', clues: ['Tide', 'Towel', 'Shell', 'Salty', 'Sand', 'Wave', 'Umbrella', 'Footprint', 'Shore', 'Sunscreen', 'Seagull', 'Breeze', 'Dune', 'Sunset'] },
      { word: 'Cinema', decoy: 'Theatre', clues: ['Curtain', 'Recline', 'Dim', 'Screen', 'Ticket', 'Row', 'Trailer', 'Surround', 'Matinee', 'Aisle', 'Projector', 'Popcorn', 'Dark', 'Seat'] },
      { word: 'Museum', decoy: 'Gallery', clues: ['Plaque', 'Velvet', 'Ancient', 'Guide', 'Exhibit', 'Rope', 'Case', 'Sculpture', 'History', 'Hall', 'Wing', 'Audio', 'Ticket', 'Relic'] },
      { word: 'Bakery', decoy: 'Cafe', clues: ['Flour', 'Warm', 'Crust', 'Apron', 'Loaf', 'Oven', 'Yeast', 'Display', 'Counter', 'Pastry', 'Dawn', 'Bread', 'Whisk', 'Scent'] },
      { word: 'Campground', decoy: 'Resort', clues: ['Tent', 'Ember', 'Pine', 'Lantern', 'Campfire', 'Trail', 'Sleeping', 'Woods', 'Stars', 'Zipper', 'Log', 'Stream', 'Backpack', 'Smoke'] },
      { word: 'Subway', decoy: 'Bus Stop', clues: ['Tunnel', 'Token', 'Underground', 'Platform', 'Turnstile', 'Map', 'Track', 'Express', 'Metro', 'Rumble', 'Stairs', 'Commute', 'Echo', 'Line'] },
      { word: 'Amusement Park', decoy: 'Zoo', clues: ['Loop', 'Ticket', 'Height', 'Spin', 'Coaster', 'Carousel', 'Fair', 'Queue', 'Carnival', 'Wheel', 'Thrill', 'Booth', 'Pass', 'Fun'] },
      { word: 'Lighthouse', decoy: 'Bridge', clues: ['Beam', 'Fog', 'Cliff', 'Spiral', 'Coast', 'Beacon', 'Storm', 'Stairs', 'Striped', 'Sailor', 'Harbor', 'Rock', 'Watch', 'Lamp'] },
      { word: 'Kitchen', decoy: 'Garage', clues: ['Steam', 'Knife', 'Counter', 'Spice', 'Sink', 'Pantry', 'Stove', 'Apron', 'Tile', 'Drawer', 'Chopping', 'Fridge', 'Cabinet', 'Kettle'] },
    ],
  },
  {
    id: 'movies',
    label: 'Movies & Entertainment',
    hint: 'Cinema & Pop Culture',
    generalClues: [
      'Story', 'Scene', 'Audience', 'Script', 'Drama', 'Episode', 'Screen', 'Acting',
      'Lights', 'Soundtrack', 'Plot', 'Role', 'Camera', 'Cast', 'Fantasy', 'Studio',
      'Applause', 'Twist', 'Genre', 'Review', 'Spotlight', 'Costume', 'Stage', 'Fan',
    ],
    entries: [
      { word: 'Superhero', decoy: 'Vigilante', clues: ['Cape', 'Origin', 'City', 'Identity', 'Mask', 'Rescue', 'Comic', 'Emblem', 'Rooftop', 'Villain', 'Power', 'Sidekick', 'Signal', 'Suit'] },
      { word: 'Vampire', decoy: 'Werewolf', clues: ['Garlic', 'Mirror', 'Night', 'Fang', 'Coffin', 'Bat', 'Stake', 'Castle', 'Moon', 'Pale', 'Immortal', 'Shadow', 'Nocturnal', 'Crimson'] },
      { word: 'Detective', decoy: 'Spy', clues: ['Clue', 'Coat', 'Alibi', 'Magnifier', 'Notebook', 'Case', 'Suspect', 'Trail', 'Mystery', 'Hat', 'Evidence', 'Interrogate', 'Board', 'Logic'] },
      { word: 'Pirate', decoy: 'Sailor', clues: ['Compass', 'Chest', 'Anchor', 'Parrot', 'Mast', 'Island', 'Flag', 'Voyage', 'Map', 'Deck', 'Spyglass', 'Gold', 'Harbor', 'Rope'] },
      { word: 'Astronaut', decoy: 'Pilot', clues: ['Orbit', 'Tether', 'Helmet', 'Zero', 'Launch', 'Module', 'Visor', 'Moon', 'Gravity', 'Radio', 'Suit', 'Shuttle', 'Stars', 'Float'] },
      { word: 'Wizard', decoy: 'Knight', clues: ['Staff', 'Spell', 'Cloak', 'Potion', 'Rune', 'Wand', 'Tower', 'Beard', 'Scroll', 'Charm', 'Robe', 'Magic', 'Cauldron', 'Book'] },
      { word: 'Stunt Double', decoy: 'Director', clues: ['Crash', 'Wire', 'Standin', 'Action', 'Harness', 'Leap', 'Helmet', 'Rig', 'Safety', 'Mat', 'Take', 'Risk', 'Replica', 'Set'] },
      { word: 'Karaoke', decoy: 'Concert', clues: ['Lyrics', 'Booth', 'Echo', 'Duet', 'Mic', 'Scroll', 'Queue', 'Chorus', 'Track', 'Pitch', 'Tempo', 'Screen', 'Room', 'Clap'] },
      { word: 'Sitcom', decoy: 'Documentary', clues: ['Laugh', 'Couch', 'Episode', 'Catchphrase', 'Season', 'Apartment', 'Banter', 'Pilot', 'Theme', 'Cast', 'Set', 'Rerun', 'Joke', 'Humor'] },
      { word: 'Trailer', decoy: 'Sequel', clues: ['Teaser', 'Voiceover', 'Cut', 'Release', 'Montage', 'Preview', 'Clip', 'Date', 'Hype', 'Reveal', 'Music', 'Short', 'Coming', 'Screen'] },
      { word: 'Red Carpet', decoy: 'Stage', clues: ['Flash', 'Gown', 'Velvet', 'Premier', 'Tuxedo', 'Banner', 'Pose', 'Awards', 'Press', 'Rope', 'Heels', 'Evening', 'Glam', 'Line'] },
      { word: 'Time Travel', decoy: 'Teleport', clues: ['Paradox', 'Future', 'Clock', 'Loop', 'Portal', 'Century', 'Past', 'Era', 'Ripple', 'Machine', 'Date', 'Gear', 'Timeline', 'Jump'] },
    ],
  },
  {
    id: 'tech',
    label: 'Tech & Gadgets',
    hint: 'Technology & Digital',
    generalClues: [
      'Device', 'Cord', 'Power', 'Hardware', 'Button', 'Port', 'Circuit', 'Signal',
      'Battery', 'Display', 'Digital', 'Upgrade', 'Compact', 'Chip', 'Plastic', 'Manual',
      'Case', 'Indicator', 'Mode', 'Setting', 'Electronic', 'Switch', 'Tech', 'Modern',
    ],
    entries: [
      { word: 'Smartphone', decoy: 'Tablet', clues: ['Pocket', 'Charger', 'Swipe', 'Notification', 'Touch', 'App', 'Glass', 'Ringtone', 'Unlock', 'Selfie', 'Battery', 'Case', 'Calls', 'Scroll'] },
      { word: 'Headphones', decoy: 'Speaker', clues: ['Foam', 'Cable', 'Bass', 'Quiet', 'Cushion', 'Band', 'Stereo', 'Studio', 'Ear', 'Jack', 'Fold', 'Audio', 'Treble', 'Cancel'] },
      { word: 'Keyboard', decoy: 'Mouse', clues: ['Switch', 'Shift', 'Click', 'Shortcut', 'Keys', 'Enter', 'Spacebar', 'Layout', 'Clack', 'Typing', 'Backlit', 'Caps', 'Tab', 'Desk'] },
      { word: 'Drone', decoy: 'Helicopter', clues: ['Propeller', 'Battery', 'Aerial', 'Controller', 'Hover', 'Gimbal', 'Quad', 'Footage', 'Remote', 'Sky', 'Blades', 'GPS', 'Flight', 'Buzz'] },
      { word: 'Wi-Fi', decoy: 'Bluetooth', clues: ['Router', 'Signal', 'Bars', 'Password', 'Modem', 'Antenna', 'Hotspot', 'Mesh', 'Network', 'Wireless', 'Fiber', 'Connect', 'Range', 'Band'] },
      { word: 'Smartwatch', decoy: 'Stopwatch', clues: ['Wrist', 'Pulse', 'Strap', 'Steps', 'Dial', 'Alert', 'Sync', 'Face', 'Sleep', 'Crown', 'Track', 'Ring', 'Band', 'Timer'] },
      { word: 'Camera', decoy: 'Binoculars', clues: ['Shutter', 'Focus', 'Lens', 'Flash', 'Tripod', 'Aperture', 'Zoom', 'Frame', 'Capture', 'Sensor', 'Strap', 'Dial', 'Portrait', 'ISO'] },
      { word: 'VR Headset', decoy: 'Projector', clues: ['Depth', 'Strap', 'Motion', 'Immersion', 'Goggle', 'Controller', 'Foam', 'Lens', '3D', 'Virtual', 'Track', 'Field', 'Visor', 'Room'] },
      { word: 'USB Drive', decoy: 'Power Bank', clues: ['Plug', 'Metal', 'Backup', 'Small', 'Port', 'Pocket', 'Folder', 'Storage', 'Keyring', 'Thumb', 'Transfer', 'Cap', 'Flash', 'Files'] },
      { word: 'Satellite', decoy: 'Rocket', clues: ['Orbit', 'Solar', 'Dish', 'Beacon', 'Space', 'Relay', 'Signal', 'Foil', 'Panel', 'Altitude', 'Map', 'Track', 'Array', 'Earth'] },
      { word: 'Printer', decoy: 'Scanner', clues: ['Toner', 'Jam', 'Tray', 'Margin', 'Ink', 'Sheet', 'Duplex', 'Copy', 'Paper', 'Roll', 'Nozzle', 'Queue', 'Cartridge', 'Print'] },
      { word: 'Microwave', decoy: 'Toaster', clues: ['Spin', 'Beep', 'Door', 'Timer', 'Tray', 'Heat', 'Defrost', 'Magnetron', 'Bowl', 'Steam', 'Buttons', 'Hum', 'Seconds', 'Reheat'] },
    ],
  },
  {
    id: 'animals',
    label: 'Animals',
    hint: 'Wildlife & Creatures',
    generalClues: [
      'Habitat', 'Creature', 'Nature', 'Wild', 'Species', 'Tracks', 'Coat', 'Motion',
      'Instinct', 'Shelter', 'Forage', 'Alive', 'Balance', 'Trail', 'Ecosystem', 'Agile',
      'Alert', 'Senses', 'Season', 'Group', 'Quiet', 'Swift', 'Natural', 'Field',
    ],
    entries: [
      { word: 'Penguin', decoy: 'Puffin', clues: ['Tuxedo', 'Waddle', 'Slide', 'Antarctic', 'Flipper', 'Iceberg', 'Colony', 'Belly', 'Snow', 'Huddle', 'Swim', 'Dive', 'Chilly', 'Beak'] },
      { word: 'Giraffe', decoy: 'Camel', clues: ['Leaves', 'Tall', 'Spots', 'Canopy', 'Savanna', 'Acacia', 'Pattern', 'Hoof', 'Tower', 'Horns', 'Graceful', 'High', 'Tongue', 'Reach'] },
      { word: 'Octopus', decoy: 'Squid', clues: ['Ink', 'Suction', 'Eight', 'Hide', 'Tentacle', 'Reef', 'Squeeze', 'Camo', 'Shell', 'Clever', 'Ocean', 'Arm', 'Deep', 'Soft'] },
      { word: 'Kangaroo', decoy: 'Rabbit', clues: ['Pouch', 'Spring', 'Tail', 'Outback', 'Leap', 'Balance', 'Grass', 'Box', 'Joey', 'Australia', 'Bound', 'Hop', 'Hind', 'Strong'] },
      { word: 'Chameleon', decoy: 'Gecko', clues: ['Blend', 'Branch', 'Curled', 'Tongue', 'Color', 'Swivel', 'Scale', 'Grip', 'Slow', 'Reptile', 'Leaf', 'Tree', 'Crest', 'Snap'] },
      { word: 'Flamingo', decoy: 'Swan', clues: ['Oneleg', 'Coral', 'Lagoon', 'Beak', 'Pink', 'Wading', 'Flock', 'Curve', 'Shallow', 'Plume', 'Marsh', 'Grace', 'Tall', 'Salt'] },
      { word: 'Dolphin', decoy: 'Whale', clues: ['Echo', 'Leap', 'Pod', 'Playful', 'Fin', 'Ocean', 'Whistle', 'Wake', 'Smart', 'Sleek', 'Surf', 'Click', 'Wave', 'Arc'] },
      { word: 'Tiger', decoy: 'Leopard', clues: ['Stripes', 'Prowl', 'Jungle', 'Whisker', 'Amber', 'Roar', 'Claw', 'Stealth', 'Orange', 'Hunt', 'Forest', 'Shadow', 'Paw', 'Fierce'] },
      { word: 'Owl', decoy: 'Hawk', clues: ['Silent', 'Turn', 'Midnight', 'Branch', 'Hoot', 'Feather', 'Talon', 'Nocturnal', 'Wisdom', 'Wing', 'Roost', 'Dusk', 'Eyes', 'Hollow'] },
      { word: 'Peacock', decoy: 'Parrot', clues: ['Fan', 'Feather', 'Royal', 'Shimmer', 'Plume', 'Eyespot', 'Strut', 'Teal', 'Crown', 'Display', 'Garden', 'Rain', 'Train', 'Proud'] },
      { word: 'Hedgehog', decoy: 'Porcupine', clues: ['Curl', 'Quill', 'Snout', 'Garden', 'Spiky', 'Ball', 'Tiny', 'Leaf', 'Dusk', 'Nose', 'Hedge', 'Roll', 'Shy', 'Path'] },
      { word: 'Koala', decoy: 'Sloth', clues: ['Eucalyptus', 'Nap', 'Cling', 'Fluffy', 'Branch', 'Gray', 'Tree', 'Ears', 'Doze', 'Australia', 'Pouch', 'Calm', 'Bark', 'Leaf'] },
    ],
  },
  {
    id: 'sports',
    label: 'Sports & Games',
    hint: 'Sports & Competition',
    generalClues: [
      'Match', 'Score', 'Team', 'Referee', 'Player', 'Trophy', 'Practice', 'Timing',
      'Crowd', 'Rule', 'Victory', 'Drill', 'Arena', 'Strategy', 'Skill', 'Focus',
      'League', 'Whistle', 'Jersey', 'Medal', 'Stamina', 'Pace', 'Rival', 'Play',
    ],
    entries: [
      { word: 'Badminton', decoy: 'Tennis', clues: ['Feather', 'Net', 'Smash', 'Court', 'Shuttle', 'Racket', 'Drop', 'Serve', 'Rally', 'Clear', 'Grip', 'Indoor', 'Strings', 'Backhand'] },
      { word: 'Football', decoy: 'Rugby', clues: ['Header', 'Corner', 'Penalty', 'Keeper', 'Pitch', 'Cleat', 'Goal', 'Offside', 'Dribble', 'Turf', 'Jersey', 'Cross', 'Save', 'Halftime'] },
      { word: 'Chess', decoy: 'Checkers', clues: ['Knight', 'Clock', 'Fork', 'Castle', 'Pawn', 'Bishop', 'Opening', 'Grid', 'Rook', 'Gambit', 'Endgame', 'Board', 'Check', 'Queen'] },
      { word: 'Carrom', decoy: 'Pool', clues: ['Powder', 'Striker', 'Corner', 'Queen', 'Disc', 'Pocket', 'Flick', 'Plywood', 'Border', 'Frame', 'Cover', 'Break', 'Slide', 'Aim'] },
      { word: 'Basketball', decoy: 'Volleyball', clues: ['Dribble', 'Hoop', 'Buzzer', 'Rebound', 'Dunk', 'Net', 'Arc', 'Pass', 'Paint', 'Layup', 'Block', 'Court', 'Steal', 'Foul'] },
      { word: 'Boxing', decoy: 'Wrestling', clues: ['Bell', 'Glove', 'Corner', 'Round', 'Jab', 'Guard', 'Ring', 'Canvas', 'Hook', 'Rope', 'Footwork', 'Coach', 'Stool', 'Bout'] },
      { word: 'Archery', decoy: 'Darts', clues: ['Quiver', 'Draw', 'Ring', 'Steady', 'Bow', 'String', 'Feather', 'Bullseye', 'Release', 'Target', 'Aim', 'Breath', 'Shaft', 'Range'] },
      { word: 'Swimming', decoy: 'Diving', clues: ['Lane', 'Goggles', 'Lap', 'Chlorine', 'Stroke', 'Cap', 'Flip', 'Deck', 'Freestyle', 'Splash', 'Wall', 'Pool', 'Glide', 'Dive'] },
      { word: 'Cycling', decoy: 'Skating', clues: ['Pedal', 'Helmet', 'Chain', 'Sprint', 'Spoke', 'Gear', 'Saddle', 'Handle', 'Brake', 'Tire', 'Road', 'Climb', 'Wheel', 'Coast'] },
      { word: 'Bowling', decoy: 'Golf', clues: ['Alley', 'Gutter', 'Spare', 'Heavy', 'Pins', 'Lane', 'Strike', 'Spin', 'Oil', 'Frame', 'Shoes', 'Roll', 'Thumb', 'Rack'] },
      { word: 'Ludo', decoy: 'Monopoly', clues: ['Four', 'Six', 'Safe', 'Token', 'Yard', 'Board', 'Dice', 'Corner', 'Home', 'Star', 'Hop', 'Turn', 'Cut', 'Race'] },
      { word: 'Table Tennis', decoy: 'Squash', clues: ['Paddle', 'Bounce', 'Spin', 'Edge', 'Ping', 'Net', 'Serve', 'Rally', 'Foam', 'Smash', 'Table', 'Quick', 'Slice', 'Chop'] },
    ],
  },
  {
    id: 'daily',
    label: 'Everyday Objects',
    hint: 'Daily Life & Home',
    generalClues: [
      'Shelf', 'Pocket', 'Drawer', 'Household', 'Routine', 'Portable', 'Plastic', 'Wooden',
      'Metal', 'Grip', 'Useful', 'Tabletop', 'Essential', 'Tidy', 'Personal', 'Compact',
      'Storage', 'Room', 'Corner', 'Daily', 'Object', 'Sturdy', 'Smooth', 'Handy',
    ],
    entries: [
      { word: 'Umbrella', decoy: 'Raincoat', clues: ['Spoke', 'Handle', 'Drizzle', 'Flip', 'Canopy', 'Strap', 'Wet', 'Shade', 'Rib', 'Fold', 'Hook', 'Storm', 'Open', 'Stand'] },
      { word: 'Backpack', decoy: 'Suitcase', clues: ['Zipper', 'Shoulder', 'Pocket', 'Campus', 'Strap', 'Buckle', 'Mesh', 'Padded', 'Carry', 'Pack', 'Books', 'Canvas', 'Loop', 'Bag'] },
      { word: 'Mirror', decoy: 'Window', clues: ['Reflect', 'Fog', 'Frame', 'Vanity', 'Glass', 'Silver', 'Mount', 'Polish', 'Double', 'Wall', 'Glance', 'Wipe', 'Shine', 'Clear'] },
      { word: 'Candle', decoy: 'Lamp', clues: ['Wick', 'Wax', 'Flicker', 'Scent', 'Jar', 'Match', 'Melt', 'Glow', 'Warm', 'Holder', 'Drip', 'Taper', 'Smoke', 'Flame'] },
      { word: 'Toothbrush', decoy: 'Comb', clues: ['Bristle', 'Mint', 'Rinse', 'Handle', 'Paste', 'Foam', 'Morning', 'Cup', 'Scrub', 'Grip', 'Night', 'Sink', 'Head', 'Fresh'] },
      { word: 'Wallet', decoy: 'Passport', clues: ['Fold', 'Receipt', 'Pocket', 'Leather', 'Slot', 'Coin', 'Bill', 'Zip', 'Card', 'Stitch', 'Slim', 'Clasp', 'Note', 'Brown'] },
      { word: 'Pillow', decoy: 'Blanket', clues: ['Feather', 'Case', 'Fluff', 'Neck', 'Soft', 'Bed', 'Foam', 'Plush', 'Sleep', 'Cotton', 'Rest', 'Tuck', 'Head', 'Cozy'] },
      { word: 'Scissors', decoy: 'Knife', clues: ['Twin', 'Pivot', 'Snip', 'Ribbon', 'Blade', 'Loop', 'Paper', 'Sharp', 'Cut', 'Hinge', 'Steel', 'Trim', 'Craft', 'Shear'] },
      { word: 'Keychain', decoy: 'Padlock', clues: ['Jingle', 'Brass', 'Ring', 'Pocket', 'Charm', 'Clasp', 'Hook', 'Metal', 'Tag', 'Bundle', 'Clip', 'Silver', 'Door', 'Loop'] },
      { word: 'Sunglasses', decoy: 'Goggles', clues: ['Tint', 'Bridge', 'Shade', 'Glare', 'Frame', 'Uv', 'Lens', 'Hinge', 'Temple', 'Summer', 'Case', 'Dark', 'Polar', 'Beach'] },
      { word: 'Alarm Clock', decoy: 'Calendar', clues: ['Snooze', 'Bell', 'Dawn', 'Bedside', 'Chime', 'Dial', 'Tick', 'Wake', 'Beep', 'Ring', 'Morning', 'Night', 'Buzz', 'Set'] },
      { word: 'Compass', decoy: 'Map', clues: ['North', 'Needle', 'Brass', 'Trail', 'Bearing', 'Dial', 'Magnet', 'South', 'Point', 'Degree', 'Hike', 'Arrow', 'Case', 'East'] },
    ],
  },
];

export const PACK_OPTIONS: readonly { id: WordPackId; label: string }[] = [
  { id: 'all', label: 'All Mixed' },
  ...WORD_PACKS.map((p) => ({ id: p.id, label: p.label })),
];

export function pickWordEntry(
  packId: WordPackId,
  usedWords: ReadonlySet<string>,
  rand: () => number = Math.random,
): { pack: WordPack; entry: WordEntry } {
  const pool: { pack: WordPack; entry: WordEntry }[] = [];
  const selectedPacks =
    packId === 'all' ? WORD_PACKS : WORD_PACKS.filter((p) => p.id === packId);

  for (const pack of selectedPacks) {
    for (const entry of pack.entries) {
      pool.push({ pack, entry });
    }
  }

  const fresh = pool.filter((item) => !usedWords.has(item.entry.word));
  const candidates = fresh.length > 0 ? fresh : pool;
  const idx = Math.floor(rand() * candidates.length) % candidates.length;
  return candidates[idx];
}

export function normalizeGuessText(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function pickFirstUnused(
  pool: readonly string[],
  usedCluesNorm: ReadonlySet<string>,
  secretNorm: string,
  rand: () => number,
): string | null {
  const fresh = pool.filter((c) => {
    const n = normalizeGuessText(c);
    return n.length > 0 && n !== secretNorm && !usedCluesNorm.has(n);
  });
  if (fresh.length === 0) return null;
  return fresh[Math.floor(rand() * fresh.length) % fresh.length];
}

export function pickUniqueCivilianClue(
  pack: WordPack,
  entry: WordEntry,
  usedCluesNorm: ReadonlySet<string>,
  rand: () => number = Math.random,
): string {
  const secretNorm = normalizeGuessText(entry.word);
  // 1) Entry-specific clues
  const fromEntry = pickFirstUnused(entry.clues, usedCluesNorm, secretNorm, rand);
  if (fromEntry) return fromEntry;
  // 2) Pack-level broad clues
  const fromPack = pickFirstUnused(pack.generalClues, usedCluesNorm, secretNorm, rand);
  if (fromPack) return fromPack;
  // 3) Universal deduction clues
  const fromGlobal = pickFirstUnused(UNIVERSAL_FALLBACK_CLUES, usedCluesNorm, secretNorm, rand);
  if (fromGlobal) return fromGlobal;
  // 4) Guaranteed unique fallback (only reachable after 70+ clues in one round)
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `Clue${i}`;
    if (!usedCluesNorm.has(normalizeGuessText(candidate))) return candidate;
  }
  return `Hint${Date.now()}`;
}

export function pickUniqueBluffClue(
  pack: WordPack,
  secretWord: string,
  usedCluesNorm: ReadonlySet<string>,
  rand: () => number = Math.random,
): string {
  const secretNorm = normalizeGuessText(secretWord);
  const otherClues = pack.entries
    .filter((e) => e.word !== secretWord)
    .flatMap((e) => e.clues);

  const fromOthers = pickFirstUnused(otherClues, usedCluesNorm, secretNorm, rand);
  if (fromOthers) return fromOthers;
  const fromPack = pickFirstUnused(pack.generalClues, usedCluesNorm, secretNorm, rand);
  if (fromPack) return fromPack;
  const fromGlobal = pickFirstUnused(UNIVERSAL_FALLBACK_CLUES, usedCluesNorm, secretNorm, rand);
  if (fromGlobal) return fromGlobal;
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `Idea${i}`;
    if (!usedCluesNorm.has(normalizeGuessText(candidate))) return candidate;
  }
  return `Bluff${Date.now()}`;
}

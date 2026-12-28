# Dodgem

Draw roads with your finger. A small 3D town grows around them, and cars that know nothing start to drive in it. They crash, they learn, and after a minute or two most of them get around your town. Then you send them to a driving test on roads they have never seen.

Play it in your browser: [dodgem.vercel.app](https://dodgem.vercel.app)

![A small 3D town on a green cutting mat, full of cars that teach themselves to drive](docs/screenshots/banner.png)

Everything in here is plain JavaScript, written from scratch: the neural network, the way it learns, the cars and the 3D picture. There is no library and no build step. The name is the British word for a bumper car.

## What you can do

- Draw roads. Where two of them touch, you get a junction with traffic lights.
- Add potholes, and danfos, the yellow minibuses of Lagos that stop wherever they like.
- Ride along in a car and see what it senses and how its neural network decides.
- Send the cars to the driving test. They wear an L sign until they pass.
- Share your town with a link. The whole town is in the link, so there is no server. When you open the town of a friend, undo brings yours back.

![A blue car waits at a red light. Lines show how far it can see, and a blue path shows where it wants to go](public/pictures/ride.webp)

## Your roads are the training data

Nobody tells the cars how to drive, and they only learn what they meet. To see how much that matters, eight classes of cars learned for 160 generations in each of the three ready-made towns. Then they took the test: ten drives for each of six exercises, on roads that no car can practice on. This is how many of the ten they passed, on average.

|                                    | Ring road | Village | City   |
| ---------------------------------- | --------- | ------- | ------ |
| Bends                              | 1.4       | 8.3     | 9.8    |
| Junctions                          | 0.4       | 8.4     | 9.9    |
| Red lights                         | 0         | 7.4     | 9.5    |
| Dead ends                          | 0         | 6.8     | 9.5    |
| Potholes                           | 0.3       | 5.5     | 8.6    |
| Danfos                             | 0.1       | 6.8     | 9.8    |
| Classes that passed the whole test | 0 of 8    | 0 of 8  | 5 of 8 |

The village has junctions, dead ends and potholes, but few of each. At home its cars pass more than nine out of ten lessons, and on new roads they fail. When yours fail, the test tells you what is missing in your town. You draw it, let them learn again and go back to the test.

`node scripts/measure.js` repeats the measurement.

## How it works

Ten times a second, a car gets 15 numbers: nine beams that measure how far it can drive, its speed, two directions from a satnav, how far away the next thing to stop for is, and two numbers about the next pothole. They go through a network with 8 hidden neurons, and out come the steering wheel and the pedal. That makes 146 weights.

Learning means finding good weights, and Dodgem does it with the cross-entropy method. Every generation has 64 brains. They all take the same short driving lessons, more of them about whatever the class is bad at, and get points for them. The next generation is spread around the average of the eight best. The lessons run in web workers, so the picture stays smooth.

[The website](https://dodgem.vercel.app/how-it-works) explains this with fewer numbers. [Decisions](docs/decisions.md) has the reasons behind it, and what each choice costs.

## Run it

You need [Node](https://nodejs.org) 22 or newer. The game itself needs nothing but a browser. The packages are for the checks.

```shell
git clone https://github.com/Aisha-Aliyu/dodgem
cd dodgem
npm install
npm start
```

Then open http://localhost:3000.

| Command                | What it does                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `npm test`             | Tests roads, cars, towns and learning. One test teaches a whole class to drive, so this takes about a minute. |
| `npm run test:browser` | Plays the game in Chrome                                                                                      |
| `npm run check`        | Checks types, style and accessibility                                                                         |

## Where things are

| Folder                                       | What is in it                                                     |
| -------------------------------------------- | ----------------------------------------------------------------- |
| [`public/src/roads`](public/src/roads)       | From a stroke of a finger to streets, junctions, lanes and routes |
| [`public/src/cars`](public/src/cars)         | How a car moves, what it senses, and its brain                    |
| [`public/src/learning`](public/src/learning) | Lessons, points, evolution and the driving test                   |
| [`public/src/town`](public/src/town)         | Houses, traffic lights, danfos, drawing tools and links           |
| [`public/src/view`](public/src/view)         | The camera, the shapes and the WebGL engine                       |
| [`public/src/ui`](public/src/ui)             | Panels, fingers and words                                         |

## What it can't do

This is a toy. The beams are never wrong, nobody crosses the street, and it never rains. The danfos follow rules, and only the small cars learn. Even in a city where the cars passed the test, one of them crashes now and then.

## License

[MIT](LICENSE). The font is [Overpass](https://github.com/RedHatOfficial/Overpass), under the [Open Font License](public/fonts/LICENSE.txt). It is based on the letters of American road signs.

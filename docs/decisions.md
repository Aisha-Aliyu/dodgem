# Decisions

The choices that shaped Dodgem, what else was possible, and what each one costs. December 2026.

## 1. Learn from points, without gradients

A car has to find 146 good weights, on a phone, in a minute or two, while somebody watches.

The usual way to train a network is to follow gradients, for example with PPO. That needs a second network that guesses how good a situation is, a memory of what happened, and code that runs the network backwards. The other way is to try many slightly different brains and keep what works.

Four ways got the same amount of time on the same roads: PPO, an evolution strategy with Adam, a CMA-ES that treats every weight on its own, and the cross-entropy method. For a network this small, the cross-entropy method did as well as the best of the others or better, and it is 55 lines of code. So that is what Dodgem uses.

It also fits the browser. Every lesson is independent, so the lessons can be split between workers, and a worker only needs weights to go in and points to come out.

The cost: this doesn't grow. With thousands of weights, guessing would take forever and gradients would win easily.

## 2. No library and no build step

Three.js for the picture and TensorFlow.js for the network would have saved weeks. They would also have hidden the two parts that this project is about.

So the network is a few loops, and the picture is WebGL with shaders written for this one scene. It draws a ground that knows the shape of the roads, many copies of a few small shapes, one shadow map, and a lens that blurs what is near and far, which makes the town look tiny. The browser loads the files as they are in this repository. TypeScript checks the types from comments, and never changes the code.

The cost: about 60 small files instead of one bundle, so the first visit needs more requests. The page lists all of them at the top, and the browser can fetch them at the same time. And every 3D effect that isn't here would have to be written first.

## 3. Ask one map how far the road is

Cars need to know how far they can drive in nine directions. Houses need a free spot. The road needs a shape, with round corners where roads meet. These could be three different calculations that don't quite agree.

Instead there is one grid with a value every half meter: the distance to the edge of the road, negative on the road and positive beside it. A beam uses it to walk forward in big steps, because it can always go as far as that distance without missing an edge. The houses use it to line up along the street. The graphics card gets the same grid as a texture and draws asphalt, curb and pavement from it.

The cost: the grid is built again whenever a road changes, and that takes tens of milliseconds. While a finger is drawing, slow phones do it less often and show a red line in the meantime.

## 4. The same seed gives the same lesson

If one brain gets an easy lesson and another one a hard one, the points say nothing. So a lesson is only a topic and a seed. Whoever gets that note, in whichever worker, builds the same lesson from it: the same start, the same route, the same red lights and the same traffic. All 64 brains of a generation take the same lessons.

The driving test works the same way. Its sixty drives are the same for everyone, on every device and on every day.

The cost: nothing in the simulation may use the clock or `Math.random`, and other cars in a lesson follow a script. They don't react to the learner.

## 5. Send bad drivers home early

Most new brains are bad, and it takes one or two lessons to see that. Testing all of them with twelve lessons would be a waste.

So all 64 take two lessons, the better half takes two more, and the best quarter takes another eight. That is 320 drives per generation instead of 768. More lessons for the best ones turned out to matter most: with four instead of eight, some classes were still failing the test after 240 generations.

The cost: a brain that is good at everything except the first two lessons is gone before it can show it.

## 6. Practice more where the class is weak

Two classes that start with other random numbers can end up very differently. One out of eight found out early that driving fast through red lights brings more points than crawling around, and it stayed like that for 250 generations.

At first every topic got the same number of lessons. Now that is true for every other lesson, and the ones in between go mostly to topics that the class fails at. A class that ignores red lights gets a lot of red lights, until stopping is worth it. With the same random numbers as before, no class gets stuck any more.

Another idea was to send in a few pupils that are much wilder than the rest. That made things worse, because the wild ones pulled the average away from what already worked.

The cost: topics that a class is good at get fewer lessons, so the bars go up and down a little.

## 7. One sense for "be ready to stop"

At first a red light and a car in front were two senses. Cars learned one of them and kept hitting the other. Both mean the same thing for a driver, so now they share one number: how far it is to whatever comes first. The cars learned faster and more reliably, because every red light also taught them something about danfos.

The cost: a car can't tell the two apart. It would have to, if it should ever drive around a danfo that has stopped.

## 8. Nobody enters a junction without room behind it

With two junctions close together, cars that waited at one of them stood in the middle of the other. Both were blocked and waited for each other forever.

Now a car only asks for green when there is room for it behind the junction, counting everyone who is already on the way there. And because people draw roads that nobody could plan for, there is a last resort: a car that hasn't moved for 40 seconds gets picked up, like one that crashed.

The cost: a road can look free and still stay red for a moment.

## 9. The player gets the same car as the neural network

The first version of the game was something to watch. When people could drive themselves, there were two ways to do it: a car made for fun, with its own physics, or the one that the neural network already had.

It is the same one. People and brains turn the same wheel, press the same pedals and slide in the same bends. That makes the autopilot very small: it puts the average brain of the class into the car of the player, and gives it the same 15 senses. What somebody taught their cars in one half of the game is worth something in the other half.

The cost: the physics are simple. There are no gears and the car doesn't lean. And whoever never taught their cars gets an autopilot that can't drive. That one is on purpose.

## 10. Trained drivers in the traffic

Cars that are still learning drive into everything, and also into a player who waits at a red light. So while somebody plays, the traffic comes from a class that has finished: 240 generations in the city, and 60 of 60 drives in the test. That is a file with 146 numbers. Once the player's own class passes the test, it takes over.

The cost: nobody can read that file, and it has to be trained again whenever the senses or the network change.

## 11. Real roads from vector tiles

To build a real place, Dodgem needs the roads around it as lines. The Overpass servers of OpenStreetMap could send exactly those, but they are overloaded and ask apps to stay away. A picture of a map has no lines in it. An own server with the roads of the whole world would be a project of its own.

Most maps in browsers draw themselves from vector tiles: small files with every line in them, cut into squares. OpenFreeMap gives them away, without a key and without a limit. Dodgem loads the ones around the place and reads the roads out with about 180 lines of its own.

Real cities don't fit on a cutting mat. The mat for a real place is half as large again, everything shrinks to about half its size, and the roads go on it one by one, with the big ones first. One that would run right beside another gets left out.

The cost: a tile also has houses, rivers and names in it that nobody needs here, and they get downloaded anyway. The game also depends on two servers that belong to somebody else. When they don't answer, everything but the real places still works.

## 12. Sounds without recordings

A recording of a motor has one speed. To follow a pedal, it has to be stretched, cut and blended with others, and somebody has to download all of them first. Here a motor is two waves and a filter, and the pitch comes from the speed of the car. An electric car has one gear and is silent when it stands. The keke and the danfo have four, and you can hear them change.

The cost: it sounds like a toy. In this town, that fits.

## 13. The game lies down when the phone stands up

A road needs a wide picture. Android can hold the long side in full screen, but an iPhone can do neither, and a sign that says "please turn your phone" doesn't help anybody who has locked the rotation.

So on a phone that is held upright, the style sheet turns the whole game by 90 degrees. People turn the phone, and everything is where it belongs. For the keyboard it stands up again, because nobody can type sideways.

The cost: the browser still reports fingers for the upright screen. Everything that looks at a finger has to ask one function where it really is.

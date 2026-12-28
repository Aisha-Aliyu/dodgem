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

The cost: about 40 small files instead of one bundle, so the first visit needs more requests. The page lists all of them at the top, and the browser can fetch them at the same time. And every 3D effect that isn't here would have to be written first.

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
